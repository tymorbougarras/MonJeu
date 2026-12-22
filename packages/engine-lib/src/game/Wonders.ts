import { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";

/**
 * SovNation wonders: thirteen famous places of the real Earth, always at the
 * same spot. Whoever owns the land a wonder stands on for two minutes holds
 * it, and earns a little more gold for as long as they do. Reasons to go
 * somewhere, never a snowball: only the first three count.
 *
 * Positions are in World 4000 tiles and scale with the map. On any other map
 * there are no wonders (Config.wonders).
 */
export interface WonderInfo {
  /** Key under wonder.name in the language files. */
  key: string;
  /** The tile that decides who has it. On land, even for one built at sea. */
  x: number;
  y: number;
}

/** The order is stored in saved games: only ever add at the end. */
export const WONDERS: readonly WonderInfo[] = [
  { key: "eiffel", x: 1953, y: 486 },
  { key: "colosseum", x: 2074, y: 565 },
  { key: "basil", x: 2354, y: 406 },
  { key: "pyramids", x: 2280, y: 712 },
  { key: "carthage", x: 2042, y: 628 },
  { key: "djenne", x: 1875, y: 897 },
  { key: "taj", x: 2813, y: 741 },
  { key: "wall", x: 3251, y: 585 },
  { key: "fuji", x: 3500, y: 643 },
  { key: "sydney", x: 3650, y: 1457 },
  { key: "liberty", x: 1074, y: 578 },
  { key: "chichen", x: 920, y: 817 },
  { key: "christ", x: 1438, y: 1327 },
];

/** How long the land must be kept before the wonder pays. */
export const WONDER_HOLD_TICKS = 2 * 60 * 10;
/** Extra gold for one wonder, in thousandths of what the country earns. */
export const WONDER_GOLD_PERMILLE = 20;
/** Only this many wonders count. */
export const WONDER_MAX_COUNTED = 3;

/** Extra gold for `held` wonders, in thousandths of what the country earns. */
export function wonderGoldPermille(held: number): number {
  return WONDER_GOLD_PERMILLE * Math.min(held, WONDER_MAX_COUNTED);
}

/** How far a wonder may shift to stay on land, on a smaller Earth. */
const SHIFT = 6;

/** Where each wonder stands on `map`: the nearest land, or null if none. */
export function wonderTiles(map: GameMap): (TileRef | null)[] {
  const scale = map.width() / 4120;
  return WONDERS.map(({ x, y }) => {
    const cx = Math.floor(x * scale);
    const cy = Math.floor(y * scale);
    let best: TileRef | null = null;
    let bestD = Infinity;
    for (let dy = -SHIFT; dy <= SHIFT; dy++) {
      for (let dx = -SHIFT; dx <= SHIFT; dx++) {
        const d = dx * dx + dy * dy;
        if (d >= bestD || !map.isValidCoord(cx + dx, cy + dy)) continue;
        const tile = map.ref(cx + dx, cy + dy);
        if (!map.isLand(tile)) continue;
        best = tile;
        bestD = d;
      }
    }
    return best;
  });
}
