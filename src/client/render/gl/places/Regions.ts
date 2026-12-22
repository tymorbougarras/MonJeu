/**
 * What part of the world a place is in: its houses, its trees and the colours
 * of its roofs. The map is read as an equirectangular Earth, like the sun
 * does, shifted a little to fit its coasts.
 */

export const enum Region {
  Temperate = 0,
  Arid = 1,
  East = 2,
  Tropic = 3,
  North = 4,
  NewWorld = 5,
}
export const REGION_COUNT = 6;

export function regionAt(
  x: number,
  y: number,
  mapW: number,
  mapH: number,
): Region {
  const lon = (x / mapW) * 360 - 180 + 8;
  const lat = 90 - (y / mapH) * 180;
  if (lat > 57) return Region.North;
  if (lon < -50) {
    if (lat > 24) return Region.NewWorld;
    return lat < -30 ? Region.Temperate : Region.Tropic;
  }
  if (lon > 98 && lat > 21) return Region.East;
  if (lat < 36.5 && lat > 14 && lon < 72) return Region.Arid;
  if (lat < 45 && lat > 30 && lon > 45 && lon < 98) return Region.Arid;
  if (lat < -20 && lon > 112 && lon < 142) return Region.Arid;
  if (Math.abs(lat) < 24) return Region.Tropic;
  return Region.Temperate;
}

type Mix = readonly string[];

export interface Look {
  houses: Mix;
  rows: Mix;
  flats: Mix;
  towers: Mix;
  /** The heart of a town, of a city. */
  heart: string;
  great: string;
  /** ...and of what has become a part of a greater one. */
  seconds: Mix;
  trees: Mix;
}

const OFFICES: Mix = ["office", "office2", "office3", "slab"];
const SKY: Mix = ["deco", "glass", "twin", "roundtower"];

export const LOOKS: readonly Look[] = [
  {
    houses: ["cottage", "gabled", "long", "ell", "villa", "cabin"],
    rows: ["terrace", "terrace2", "shops"],
    flats: ["court", "flats", "flats2", "flats3"],
    towers: [...OFFICES, ...SKY],
    heart: "townhall",
    great: "capitol",
    seconds: ["church", "townhall", "office3", "church"],
    trees: ["tree", "tree2", "bush"],
  },
  {
    houses: ["riad", "riad2", "riad3", "riad"],
    rows: ["shops", "riad2", "flats3"],
    flats: ["flats3", "flats", "riad3"],
    towers: [...OFFICES, "glass", "roundtower", "twin"],
    heart: "mosque",
    great: "capitol",
    seconds: ["mosque", "townhall", "office3"],
    trees: ["palm", "palm", "bush"],
  },
  {
    houses: ["eastern", "eastern", "cottage", "villa"],
    rows: ["shops", "terrace", "eastern"],
    flats: ["flats", "flats2", "flats3"],
    towers: [...OFFICES, "glass", "twin", "roundtower"],
    heart: "temple",
    great: "capitol",
    seconds: ["temple", "office3", "temple"],
    trees: ["tree", "fir2", "bush"],
  },
  {
    houses: ["villa", "cottage", "gabled", "riad2"],
    rows: ["terrace", "shops", "terrace2"],
    flats: ["flats3", "flats", "flats2"],
    towers: [...OFFICES, "glass", "roundtower"],
    heart: "townhall",
    great: "capitol",
    seconds: ["church", "townhall", "office3", "church"],
    trees: ["palm", "tree2", "bush"],
  },
  {
    houses: ["gabled", "cabin", "cottage", "long"],
    rows: ["terrace2", "terrace"],
    flats: ["flats2", "court", "flats"],
    towers: [...OFFICES, "deco"],
    heart: "townhall",
    great: "capitol",
    seconds: ["church", "townhall", "office3", "church"],
    trees: ["fir", "fir2", "fir"],
  },
  {
    houses: ["ell", "long", "cottage", "villa"],
    rows: ["shops", "terrace2", "terrace"],
    flats: ["flats2", "flats", "office3"],
    towers: [...OFFICES, ...SKY, "deco", "glass"],
    heart: "townhall",
    great: "capitol",
    seconds: ["church", "townhall", "office3", "church"],
    trees: ["tree", "tree2", "fir2"],
  },
];
