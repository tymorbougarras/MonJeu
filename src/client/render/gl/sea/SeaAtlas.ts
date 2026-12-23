/**
 * The pictures of everything that lives and lies in the seas
 * (scripts/sovnation/sea_atlas.py), by name. Sizes are in atlas pixels, PX to
 * a tile as on the land.
 */

import atlas from "resources/atlases/sea-atlas.json";
import { SEA_COLORS } from "./SeaColors";

export interface SeaPicture {
  /** Its number: the row of the pass's table. */
  readonly index: number;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  /** Of its movement, side by side, and how many a second. */
  readonly frames: number;
  readonly rate: number;
  /** Headings one under the other: 0 to the east, then clockwise. */
  readonly turns: number;
  /** How far its shadow falls. */
  readonly shadow: readonly number[];
}

export const SEA_PICTURES: readonly SeaPicture[] = Object.entries(
  atlas.pictures,
).map(([name, p], index) => ({ index, name, ...p }));
export const SEA_MATERIALS: readonly string[] = atlas.materials;

const byName = new Map(SEA_PICTURES.map((p) => [p.name, p]));

export function seaPicture(name: string): SeaPicture {
  const found = byName.get(name);
  if (found === undefined) throw new Error(`No picture of a ${name}`);
  return found;
}

/** All those of one kind: `reef-stag` gives reef-stag0, reef-stag1... */
export function seaPictures(kind: string): readonly SeaPicture[] {
  const all: SeaPicture[] = [];
  for (let i = 0; byName.has(`${kind}${i}`); i++) {
    all.push(byName.get(`${kind}${i}`)!);
  }
  return all.length > 0 ? all : [seaPicture(kind)];
}

/** Colours, a row to each realm: RGBA8. */
export function seaPaints(realms: number): Uint8Array<ArrayBuffer> {
  const wide = SEA_MATERIALS.length;
  const out = new Uint8Array(wide * realms * 4);
  SEA_MATERIALS.forEach((name, i) => {
    const colour = SEA_COLORS[name];
    if (colour === undefined) throw new Error(`No colour for ${name}`);
    for (let r = 0; r < realms; r++) {
      const hex = typeof colour === "string" ? colour : colour[r];
      const rgb = parseInt(hex.slice(1), 16);
      out.set(
        [rgb >> 16, (rgb >> 8) & 255, rgb & 255, 255],
        (r * wide + i) * 4,
      );
    }
  });
  return out;
}
