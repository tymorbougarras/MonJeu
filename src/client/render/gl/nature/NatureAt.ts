/**
 * NatureAt — what grows at a point of the map, and what became of it, for the
 * card in the corner. The words are the ones of `nature.*` in the languages.
 */

import type { Flora, Found } from "./Flora";
import { type PlantName, Years } from "./NatureAtlas";
import type { Sights } from "./Sights";

export type NatureKind = "tree" | "plant" | "stone" | "ground" | "sight";
export type NatureState =
  | "young"
  | "grown"
  | "old"
  | "burning"
  | "burnt"
  | "broken"
  | "felled"
  | "stump"
  | "gone"
  | "regrowing";

export interface NatureSeen {
  kind: NatureKind;
  /** Key of its name: `nature.plant.oak`, `nature.land.taiga`,
   *  `nature.sight.uluru`. */
  name: string;
  /** Key of the wood it stands in (`nature.wood.taiga`), or null. */
  wood: string | null;
  /** Of a tree; `nature.state.*` says it. */
  state: NatureState | null;
}

const STONES: ReadonlySet<PlantName> = new Set<PlantName>([
  "rock",
  "limestone",
  "redrock",
  "basalt",
  "dune",
  "termites",
]);
const PLANTS: ReadonlySet<PlantName> = new Set<PlantName>([
  "grass",
  "tallgrass",
  "reeds",
  "papyrus",
  "fern",
  "heather",
  "cushion",
  "flowers",
  "log",
  "maquis",
  "thorn",
  "tumble",
  "agave",
]);
/** What is drawn in the place of a tree that is no more. */
const LEFT: Partial<Record<PlantName, NatureState>> = {
  burning: "burning",
  snag: "burnt",
  burntstump: "burnt",
  broken: "broken",
  felled: "felled",
  stump: "stump",
  crater: "gone",
  sprout: "regrowing",
  pioneers: "regrowing",
};

function stateOf({ plant, was, years, due }: Found): NatureState {
  const left = LEFT[plant.name];
  if (left !== undefined && plant !== was) return left;
  if (years < due) return "regrowing";
  return years === Years.Old
    ? "old"
    : years === Years.Grown
      ? "grown"
      : "young";
}

/** What is at that point (tiles, and parts of them); null at sea. */
export function natureAt(
  flora: Flora,
  x: number,
  y: number,
  sights: Sights | null = null,
): NatureSeen | null {
  const sight = sights?.at(x, y);
  if (sight) {
    const name = `nature.sight.${sight.name}`;
    return { kind: "sight", name, wood: null, state: null };
  }
  const land = flora.landAt(x, y);
  if (land === "") return null;
  const found = flora.plantAt(x, y);
  const wood =
    (found?.wood ?? flora.wooded(x, y)) && flora.woody(land)
      ? `nature.wood.${land}`
      : null;
  if (found === null) {
    return { kind: "ground", name: `nature.land.${land}`, wood, state: null };
  }
  const name = `nature.plant.${found.was.name}`;
  if (STONES.has(found.was.name)) {
    return { kind: "stone", name, wood, state: null };
  }
  const kind = PLANTS.has(found.was.name) ? "plant" : "tree";
  const state = stateOf(found);
  // Of grass, only that it burnt or comes back is worth saying.
  const plain = state === "young" || state === "grown" || state === "old";
  return { kind, name, wood, state: kind === "plant" && plain ? null : state };
}
