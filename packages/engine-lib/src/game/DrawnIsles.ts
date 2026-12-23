import type { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";

/**
 * SovNation: islands that are drawn on the sea but are not on the map: the
 * file of World 4000 has only water there, and it can't change, or every saved
 * game would be refused. Ships go round them all the same. Rows of the full
 * map: [y, first x, last x].
 */
const DJERBA = [
  [652, 2046, 2051],
  [653, 2046, 2052],
  [654, 2046, 2054],
  [655, 2046, 2054],
  [656, 2045, 2054],
  [657, 2045, 2053],
  [658, 2046, 2052],
  [659, 2049, 2052],
  // Its southern point, and the causeway.
  [660, 2050, 2051],
  [661, 2050, 2051],
] as const;

const WORLD_4000 = { width: 4120, height: 2060 };
/** Of the half-size map, in a game on the whole map and in a compact one. */
const MINI_WIDTHS: readonly number[] = [2060, 1030];

/**
 * The tiles of the half-size map `mini` that those islands stand on; none on
 * another map than theirs.
 */
export function drawnIsles(mini: GameMap): TileRef[] {
  const { width, height } = WORLD_4000;
  const scale = width / mini.width();
  if (!MINI_WIDTHS.includes(mini.width()) || mini.height() * scale !== height) {
    return [];
  }
  const cells = new Set<TileRef>();
  for (const [y, first, last] of DJERBA) {
    for (let x = first; x <= last; x++) {
      const cell = mini.ref(Math.floor(x / scale), Math.floor(y / scale));
      if (mini.isWater(cell)) cells.add(cell);
    }
  }
  return [...cells];
}
