/**
 * The pictures of everything that stands on the land
 * (scripts/sovnation/place_atlas.py), by name. Sizes are in atlas pixels,
 * PX to a tile.
 */

import atlas from "resources/atlases/place-atlas.json";

/** Atlas pixels to a tile. */
export const PX = 6;

export interface Picture {
  /** Its number: the row of the pass's table. */
  index: number;
  name: string;
  /** x, y, w, h in the atlas; other frames stand to its right. */
  at: readonly number[];
  /** The middle of its plot's south edge, from its top left corner. */
  foot: readonly number[];
  /** The ground it takes, w and d. */
  plot: readonly number[];
  /** How far it rises over its plot. */
  rise: number;
  frames: number;
}

export const PICTURES: readonly Picture[] = atlas.pictures.map((p, index) => ({
  index,
  ...p,
}));
export const PLACE_MATERIALS: readonly string[] = atlas.materials;
export const PLACE_ATLAS_SIZE: readonly number[] = atlas.size;

const byName = new Map(PICTURES.map((p) => [p.name, p]));

/** The houses war can break, each hurt, in ruins and being put up again
 *  (scripts/sovnation/place_harm.py). */
const broken = PICTURES.map(({ name }) =>
  ["hurt", "ruin", "site"].flatMap((s) => byName.get(`${name}~${s}`) ?? []),
);

/** What war makes of it, by Harm - 1; none of what is no house. */
export function brokenOf(p: Picture): readonly Picture[] {
  return broken[p.index];
}

export function picture(name: string): Picture {
  const found = byName.get(name);
  if (found === undefined) throw new Error(`No picture of a ${name}`);
  return found;
}
