/**
 * The pictures of the plants (scripts/sovnation/nature_atlas.py), by name.
 * Each has a few pictures at each of its ages; what its colours are at each
 * time of the year is the palette's to say.
 */

import atlas from "resources/atlases/nature-atlas.json";

export type PlantName = keyof typeof atlas.plants;

/** How old a plant is, or what is left of it. */
export const enum Years {
  Sapling = 0,
  Young = 1,
  Grown = 2,
  Old = 3,
}

export interface Plant {
  name: PlantName;
  /** Of the wide lattice: it stands above all others. */
  giant: boolean;
  /** Its pictures at each age: the first one, and how many. */
  ages: readonly (readonly [first: number, count: number])[];
}

export const PLANT_CELL = atlas.cell as [number, number];
export const PLANT_FOOT = atlas.foot as [number, number];
/** How far a small plant goes from its foot: x0 x1 y0 y1. */
export const PLANT_REACH = atlas.reach as [number, number, number, number];
export const ATLAS_COLS = atlas.cols;
export const ATLAS_ROWS = atlas.rows;
export const SHADES = atlas.shades;
export const LOOKS: readonly string[] = atlas.looks;
export const PLANT_MATERIALS: readonly string[] = atlas.materials;

interface Raw {
  at: number;
  ages: Partial<Record<"0" | "1" | "2" | "3", number[]>>;
  giant?: boolean;
}

const plants = new Map<string, Plant>();
/** What each picture is, by its number. */
const pictured: [Plant, Years][] = [];
for (const [name, raw] of Object.entries(atlas.plants) as [PlantName, Raw][]) {
  const grown = raw.ages[2] ?? raw.ages[1]!;
  // An age that has no picture of its own looks like the next one.
  const younger = raw.ages[1] ?? grown;
  const ages = [raw.ages[0] ?? younger, younger, grown, raw.ages[3] ?? grown];
  const plant: Plant = {
    name,
    giant: raw.giant === true,
    ages: ages.map(([first, n]) => [raw.at + first, n] as const),
  };
  plants.set(name, plant);
  plant.ages.forEach(([first, n], age) => {
    for (let i = 0; i < n; i++) pictured[first + i] ??= [plant, age];
  });
}

export function plant(name: PlantName): Plant {
  return plants.get(name)!;
}

/** What a picture shows. */
export function plantOf(picture: number): readonly [Plant, Years] | undefined {
  return pictured[picture];
}

/** One of its pictures at that age; `luck` 0..1 chooses. */
export function pictureOf(p: Plant, age: Years, luck: number): number {
  const [first, n] = p.ages[age];
  return first + Math.min(n - 1, Math.floor(luck * n));
}
