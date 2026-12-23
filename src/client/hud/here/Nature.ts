import type { NatureSeen } from "../../render/gl/nature/NatureAt";
import { translateText } from "../../Utils";
import type { Line, Look } from "./Look";

/** Nothing that grows is drawn from farther than this (CSS pixels a tile). */
const DRAWN = 1.5;

/**
 * What grows there, as the map draws it; null from too far. Over water, only a
 * famous place: falls lie on their river.
 */
export function natureOf(look: Look): NatureSeen | null {
  const { game, tile, view, scale, x, y } = look;
  const seen = scale >= DRAWN ? (view?.natureAt(x, y) ?? null) : null;
  return seen !== null && (isSight(seen) || game.isLand(tile)) ? seen : null;
}

/** A famous place ("Le Grand Canyon"): it is what the whole spot is. */
export const isSight = ({ kind }: NatureSeen): boolean =>
  String(kind) === "sight";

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
