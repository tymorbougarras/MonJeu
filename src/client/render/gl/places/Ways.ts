/**
 * Ways — how each part of the world builds the roads from town to town: what
 * they are made of, what is painted on them, what grows beside them, which
 * side people drive on.
 */

import type { Rgb8 } from "./Styles";

export interface Ways {
  /** What the first track is made of, then the road. Highways are tar. */
  track: string;
  road: string;
  /** The lines on it. */
  line: Rgb8;
  /** What lies between the two halves of a highway. */
  verge: Rgb8;
  /** What bridges are made of, on a track or a road, and on a highway. */
  bridges: readonly [string, string];
  /** What stands along it. */
  along: readonly string[];
  left?: boolean;
}

const WHITE: Rgb8 = [246, 240, 224];
const YELLOW: Rgb8 = [246, 202, 84];
const LAWN: Rgb8 = [112, 152, 84];
const DUST: Rgb8 = [214, 184, 134];
const LATERITE: Rgb8 = [176, 104, 66];

const PLAIN: Ways = {
  track: "soil",
  road: "asphalt",
  line: WHITE,
  verge: LAWN,
  bridges: ["stone", "steel"],
  along: ["tree"],
};
const DRY: Ways = { ...PLAIN, track: "flat", verge: DUST, along: ["palm"] };
/** Red earth, where the tar only comes with the highways. */
const RED: Ways = {
  ...PLAIN,
  track: "rust",
  road: "rust",
  verge: LATERITE,
  bridges: ["wood", "concrete"],
  along: ["palm"],
};
const NEW_WORLD: Ways = { ...PLAIN, line: YELLOW, bridges: ["wood", "steel"] };

/** By the name of the style. */
export const WAYS: Readonly<Record<string, Ways>> = {
  british: { ...PLAIN, along: ["bush"], left: true },
  french: { ...PLAIN, along: ["tree2"] },
  dutch: { ...PLAIN, road: "brick", bridges: ["brick", "steel"] },
  central: PLAIN,
  alpine: { ...PLAIN, along: ["fir", "fir2"], bridges: ["stone", "stone"] },
  iberian: { ...PLAIN, along: ["olivetree"], verge: DUST },
  italian: { ...PLAIN, along: ["cypress"], bridges: ["brick", "stone"] },
  aegean: { ...PLAIN, road: "paving", along: ["olivetree"], verge: DUST },
  ottoman: { ...PLAIN, along: ["cypress", "tree"] },
  slavic: { ...PLAIN, along: ["birch"], bridges: ["wood", "steel"] },
  nordic: {
    ...PLAIN,
    line: YELLOW,
    along: ["birch", "fir"],
    bridges: ["wood", "steel"],
  },
  arctic: { ...PLAIN, track: "rock", road: "rock", line: YELLOW, along: [] },
  siberian: {
    ...PLAIN,
    along: ["birch", "fir"],
    bridges: ["wood", "steel"],
  },
  maghreb: { ...DRY, bridges: ["wall2", "concrete"] },
  tunisian: {
    ...DRY,
    along: ["olivetree", "palm"],
    bridges: ["stone", "concrete"],
  },
  jerid: { ...DRY, bridges: ["stone", "concrete"] },
  saharan: { ...DRY, road: "flat", along: [] },
  nile: DRY,
  levant: { ...DRY, along: ["cypress"] },
  gulf: { ...DRY, bridges: ["stone", "white"] },
  persian: { ...DRY, along: ["cypress"], bridges: ["brick", "concrete"] },
  steppe: { ...PLAIN, along: [], verge: DUST, bridges: ["wood", "concrete"] },
  indian: { ...PLAIN, left: true, bridges: ["brick", "steel"] },
  dravidian: { ...PLAIN, along: ["palm"], left: true },
  himalayan: {
    ...PLAIN,
    track: "rock",
    along: ["flags"],
    left: true,
    bridges: ["wood", "stone"],
  },
  siamese: {
    ...PLAIN,
    along: ["palm"],
    left: true,
    bridges: ["wood", "gold"],
  },
  malay: { ...RED, road: "asphalt", left: true },
  chinese: { ...PLAIN, along: ["bamboo", "tree"], bridges: ["stone", "red"] },
  korean: { ...PLAIN, along: ["fir", "blossom"] },
  japanese: {
    ...PLAIN,
    along: ["blossom"],
    left: true,
    bridges: ["red", "white"],
  },
  sahel: { ...RED, along: ["acacia"] },
  savanna: { ...RED, along: ["acacia"], left: true },
  guinean: RED,
  cape: { ...NEW_WORLD, left: true, bridges: ["stone", "concrete"] },
  australian: {
    ...PLAIN,
    track: "rust",
    verge: LATERITE,
    along: ["bush"],
    left: true,
    bridges: ["wood", "steel"],
  },
  polynesian: { ...DRY, road: "flat", bridges: ["wood", "wood"] },
  atlantic: {
    ...NEW_WORLD,
    along: ["tree", "tree2"],
    bridges: ["brick", "copper"],
  },
  western: { ...NEW_WORLD, verge: DUST, along: [], bridges: ["wood", "rust"] },
  canadian: { ...NEW_WORLD, along: ["fir", "fir2"] },
  mexican: {
    ...NEW_WORLD,
    verge: DUST,
    along: ["cactus"],
    bridges: ["wall2", "concrete"],
  },
  caribbean: { ...DRY, line: YELLOW, bridges: ["wood", "concrete"] },
  andean: {
    ...NEW_WORLD,
    track: "paving",
    verge: DUST,
    along: [],
    bridges: ["wood", "stone"],
  },
  amazonian: { ...RED, bridges: ["wood", "wood"] },
  brazilian: { ...NEW_WORLD, along: ["palm"], bridges: ["stone", "white"] },
  platine: { ...NEW_WORLD, along: ["tree"] },
};
