/**
 * What each building of the game wants on the map besides its own picture:
 * the parts it would like around it, in the order it gets them as it is
 * upgraded, and the land it works. Estate.ts finds each part a place.
 */

import { Ground } from "./Plan";
import { stageOf } from "./Stages";
import type { Style } from "./Styles";

export type Part =
  /** Pictures side by side; the first of these rows that fits is built. */
  | {
      how: "stand";
      rows: readonly (readonly string[])[];
      yard: string;
      /** The way to it: made for lorries, for boots and tractors, or none. */
      way: "tar" | "track" | null;
    }
  | { how: "runway" }
  /** Out over the water, with a ship alongside. */
  | { how: "pier"; ship: string | null }
  | { how: "moored"; name: string }
  /** As near to the water as it gets, away from the rest. */
  | { how: "ashore"; name: string }
  /** The trees of the region, in rows. */
  | { how: "orchard" };

type Way = "tar" | "track" | null;
const stand = (yard: string, way: Way, ...rows: string[][]): Part => ({
  how: "stand",
  rows,
  yard,
  way,
});

const RUNWAY: Part = { how: "runway" };
const jets = stand("asphalt", "tar", ["jet", "jet2"], ["jet"]);
const hangars = stand("paving", "tar", ["hangar", "hangar"], ["hangar"]);
const radar = stand("grass", "track", ["radar"]);

const freight: Part = { how: "pier", ship: "barge" };
const jetty: Part = { how: "pier", ship: "boats" };
const moored: Part = { how: "moored", name: "boats" };
const light: Part = { how: "ashore", name: "lighthouse" };
const quay = stand("paving", "tar", ["gantry", "stacks"], ["stacks"]);
const crates = stand("paving", "tar", ["stacks"]);
const boxes = stand("paving", "tar", ["stacks2", "stacks"], ["stacks2"]);

const tanks = stand("paving", "tar", ["tanks"]);
const hall = stand("paving", "tar", ["hall"]);

const signals = stand("grass", "track", ["signalbox"]);
const water = stand("soil", "track", ["railwater"]);
const shed = stand("soil", "track", ["roundhouse"]);

const bunker = stand("soil", "track", ["bunker"]);
const launcher = stand("soil", "track", ["launcher"]);
const tower = stand("soil", null, ["watchtower"]);
const pits = stand("soil", null, ["sandbags"]);

const bales = stand("hay", null, ["bales"]);
const pump = stand("soil", "track", ["pumpjack"]);
const flare = stand("soil", null, ["flare"]);
const digger = stand("soil", "track", ["digger"]);
const logs = stand("soil", "track", ["logs", "logs"], ["logs"]);

/** What a farm's region keeps by its fields (Styles.ts). */
const HUSBANDRY: Readonly<Record<string, Part>> = {
  windmill: stand("grass", "track", ["windmill"]),
  greenhouse: stand("grass", "track", ["greenhouse"]),
  bales,
  cows: stand("grass", null, ["cows"]),
  sheep: stand("grass", null, ["sheep"]),
  logs,
  bushes: stand("soil", null, ["bushes", "bushes"], ["bushes"]),
  orchard: { how: "orchard" },
};

export interface Work {
  /** The main picture at a level. */
  main(level: number, style: Style): string;
  /** Pixels it stands south of its spot at a level, on the rails it is for;
   *  none: it has nothing to do with them. */
  onRails?(level: number): number;
  /** What it stands on. */
  floor: string;
  /** Parts at level 1, then what the further levels add, over and over. */
  first: readonly Part[];
  more: readonly Part[];
}

const work = (
  main: string | Work["main"],
  floor: string,
  first: readonly Part[],
  more: readonly Part[],
): Work => ({
  main: typeof main === "string" ? () => main : main,
  floor,
  first,
  more,
});

/** Another picture at each stage it goes through as it is enlarged. */
const staged =
  (...names: readonly [string, string, string]): Work["main"] =>
  (level) =>
    names[stageOf(level) - 1];

/** The farm of a region, the great farm, the estate (place_estates.py). */
const farmhouse: Work["main"] = (level, { farms }) =>
  farms.house + ["", "2", "3"][stageOf(level) - 1];

/** A country station, a town's, the great one of a capital, built the way of
 *  its region (place_rail.py): their tracks run right over its tile. */
const RAIL_SIZES = ["halt", "station", "terminus"] as const;
const RAIL_SITS = [4, 7, 11.5] as const;
const railStation: Work = {
  main: (level, { rail }) => `${rail}_${RAIL_SIZES[stageOf(level) - 1]}`,
  onRails: (level) => RAIL_SITS[stageOf(level) - 1],
  floor: "paving",
  first: [signals, boxes],
  more: [water, hall, shed, boxes, hall],
};

export const WORKS: Readonly<Record<string, Work>> = {
  Airport: work(
    staged("terminal", "terminal2", "terminal3"),
    "paving",
    [RUNWAY, jets, hangars, radar],
    [hangars, RUNWAY, jets],
  ),
  Port: work(
    staged("harbour", "harbour2", "harbour3"),
    "paving",
    [freight, crates, moored],
    [quay, freight, light, boxes, jetty],
  ),
  Factory: railStation,
  "Missile Silo": work(
    staged("silo", "base", "strategic"),
    "soil",
    [bunker, radar],
    [launcher, bunker, tower],
  ),
  "SAM Launcher": work(
    staged("sam", "sam2", "shield"),
    "soil",
    [launcher],
    [radar, launcher, pits],
  ),
  "Defense Post": work("fort", "soil", [pits, tower], [pits, bunker, tower]),
  "Coastal Battery": work(
    staged("battery", "fort2", "fortress"),
    "soil",
    [bunker],
    [pits, tower],
  ),
  Farm: work(farmhouse, "soil", [], []),
  "Oil Well": work("oil", "soil", [pump, pump, flare], [pump]),
  "Gas Field": work("gas", "soil", [flare, tanks], [tanks]),
  "Gold Mine": work("goldmine", "soil", [digger, logs], [digger]),
  "Grain Fields": work("grain", "soil", [bales, bales], [bales]),
  Plantation: work(
    "plantation",
    "soil",
    [{ how: "orchard" }],
    [{ how: "orchard" }],
  ),
  Fishery: work("fishery", "soil", [jetty, moored], [moored]),
  "Rare Earth Mine": work("pit", "soil", [digger, tanks], [digger]),
  "Lumber Camp": work("sawmill", "soil", [logs, logs], [logs]),
  "Uranium Mine": work("uranium", "paving", [digger, bunker], [digger]),
};

/** Most parts of one building: past that, a level only shows on its token. */
const MOST = 12;

/** Every part a building has at a level, those of a lower level first. */
export function partsOf(type: string, level: number, style: Style): Part[] {
  const known = WORKS[type];
  if (known === undefined) return [];
  let { first, more } = known;
  if (type === "Farm") {
    const kept = style.farms.keeps.map((name) => HUSBANDRY[name]);
    first = kept.slice(0, 2);
    more = [...kept.slice(2), ...kept];
  }
  const out = [...first];
  for (let l = 1; l < level && more.length > 0 && out.length < MOST; l++) {
    out.push(more[(l - 1) % more.length]);
  }
  return out;
}

/** The land a building works, all round it. */
export interface Acres {
  /** Tiles, at level 1 and for each root of a level more. */
  reach: number;
  grows: number;
  crops: Ground;
}

export const ACRES: Readonly<Record<string, Acres>> = {
  Farm: { reach: 8, grows: 3, crops: Ground.Fields },
  "Grain Fields": { reach: 11, grows: 0, crops: Ground.Wheat },
  Plantation: { reach: 10, grows: 0, crops: Ground.Rows },
  "Lumber Camp": { reach: 10, grows: 0, crops: Ground.Rows },
};
