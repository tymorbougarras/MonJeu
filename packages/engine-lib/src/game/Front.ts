import { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";

/**
 * SovNation single-front attacks: which stretch of a shared border a press
 * attacks. The engine seeds the attack with it, and the client lights the
 * same stretch under the cursor before the click.
 */

/** How far from the pressed tile the shared border is looked for. */
export const FRONT_SEARCH_RADIUS = 48;
/** Half the width of a front opened on the wilderness. */
export const FRONT_WILD_HALF_WIDTH = 10;
/** The most shared-border tiles one front takes in at once. */
export const FRONT_MAX_TILES = 300;

/**
 * An `owner` tile with a passable `target` land tile next to it, or at the
 * other end of a military bridge.
 */
export function isSharedBorder(
  map: GameMap,
  owner: number,
  target: number,
  tile: TileRef,
  buf: TileRef[] = [0, 0, 0, 0],
): boolean {
  if (map.ownerID(tile) !== owner) return false;
  const n = map.neighbors4(tile, buf);
  for (let i = 0; i < n; i++) {
    const nb = buf[i];
    if (map.ownerID(nb) === target && map.isLand(nb) && !map.isImpassable(nb)) {
      return true;
    }
  }
  return map.frontsAcross(tile).some((far) => map.ownerID(far) === target);
}

/** The shared-border tile nearest to `front` within FRONT_SEARCH_RADIUS. */
export function nearestSharedBorderTile(
  map: GameMap,
  owner: number,
  target: number,
  front: TileRef,
  radius = FRONT_SEARCH_RADIUS,
): TileRef | null {
  const fx = map.x(front);
  const fy = map.y(front);
  const buf: TileRef[] = [0, 0, 0, 0];
  for (let r = 0; r <= radius; r++) {
    // Ring of Chebyshev radius r, scanned in a fixed order (determinism).
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = fx + dx;
        const y = fy + dy;
        if (!map.isValidCoord(x, y)) continue;
        const t = map.ref(x, y);
        if (isSharedBorder(map, owner, target, t, buf)) return t;
      }
    }
  }
  return null;
}

/**
 * The owner's tiles along the stretch of border a press at `front` attacks,
 * in the order the attack takes them in: the connected run of shared
 * border from the nearest one (ending at the sea or at a third country),
 * or, against the wilderness, the run within FRONT_WILD_HALF_WIDTH. Empty
 * when no shared border lies within reach.
 */
export function frontSegment(
  map: GameMap,
  owner: number,
  target: number,
  front: TileRef,
  wild: boolean,
  radius = FRONT_SEARCH_RADIUS,
): TileRef[] {
  const start = nearestSharedBorderTile(map, owner, target, front, radius);
  if (start === null) return [];
  const sx = map.x(start);
  const sy = map.y(start);
  const inReach = (t: TileRef) =>
    !wild ||
    Math.max(Math.abs(map.x(t) - sx), Math.abs(map.y(t) - sy)) <=
      FRONT_WILD_HALF_WIDTH;
  const buf: TileRef[] = [0, 0, 0, 0];
  const seen = new Set<TileRef>([start]);
  const queue: TileRef[] = [start];
  for (let qi = 0; qi < queue.length && qi < FRONT_MAX_TILES; qi++) {
    map.forEachNeighborWithDiag(queue[qi], (n) => {
      if (
        !seen.has(n) &&
        inReach(n) &&
        isSharedBorder(map, owner, target, n, buf)
      ) {
        seen.add(n);
        queue.push(n);
      }
    });
  }
  return queue.slice(0, FRONT_MAX_TILES);
}
