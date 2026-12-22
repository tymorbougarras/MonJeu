import type { NatureSeen } from "../../render/gl/nature/NatureAt";
import { translateText } from "../../Utils";
import type { Line, Look } from "./Look";

/** Nothing that grows is drawn from farther than this (CSS pixels a tile). */
const DRAWN = 1.5;

/** What grows there, as the map draws it; null at sea or from too far. */
export function natureOf({ view, scale, x, y }: Look): NatureSeen | null {
  return scale >= DRAWN ? (view?.natureAt(x, y) ?? null) : null;
}

/** A famous place ("La Grande Barrière"): it is what the whole spot is. */
const isSight = ({ kind }: NatureSeen): boolean => String(kind) === "sight";

/** "Forêt de cèdres et de pins", or the open land around. */
export const nameOf = (seen: NatureSeen): string | null =>
  isSight(seen)
    ? translateText(seen.name)
    : seen.wood !== null
      ? translateText(seen.wood)
      : seen.kind === "ground"
        ? translateText(seen.name)
        : null;

/** The tree under the cursor, and what became of it. */
export function treeLine(seen: NatureSeen | null): Line | null {
  if (seen === null || seen.kind === "ground" || isSight(seen)) return null;
  const name = translateText(seen.name);
  const state = seen.state;
  return {
    icon:
      state === "burning"
        ? "fire-wild"
        : seen.kind === "stone"
          ? "terrain"
          : seen.kind === "tree"
            ? "tree"
            : "leaf",
    text:
      state === null
        ? name
        : `${name} · ${translateText(`nature.state.${state}`)}`,
    tone: "quiet",
  };
}
