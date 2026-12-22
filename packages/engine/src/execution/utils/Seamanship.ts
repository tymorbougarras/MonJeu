import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { Game } from "../../game/Game";
import { launchTile, nearestWater } from "./NavalFormation";
import { hasWaterLineOfSight } from "./WaterLineOfSight";

/**
 * SovNation: how ships hold a course. They used to pick each patrol point at
 * random, half of them behind the ship, and to lie on the port's own tile,
 * ashore, one on top of the other.
 */

/** A leg shorter than this counts as a turn: ships would fidget. */
const SHORT_LEG_TILES = 20;

/**
 * Of `choices`, the one a ship at `here`, coming from `behind`, reaches with
 * the least turning, in a straight line if it can. Ties go to the first.
 */
export function steadiestCourse(
  mg: Game,
  here: TileRef,
  behind: TileRef,
  choices: readonly TileRef[],
  shortLeg = SHORT_LEG_TILES,
): TileRef {
  const x = mg.x(here);
  const y = mg.y(here);
  const cx = x - mg.x(behind);
  const cy = y - mg.y(behind);
  const speed = Math.sqrt(cx * cx + cy * cy);
  let best = choices[0];
  let bestCost = Infinity;
  for (const tile of choices) {
    const dx = mg.x(tile) - x;
    const dy = mg.y(tile) - y;
    const length = Math.sqrt(dx * dx + dy * dy);
    if (length === 0) continue;
    // 0 straight ahead, 2 straight behind.
    let cost = speed === 0 ? 0 : 1 - (cx * dx + cy * dy) / (speed * length);
    if (length < shortLeg) cost += 1 - length / shortLeg;
    if (cost < bestCost && !hasWaterLineOfSight(mg, here, tile)) cost += 0.75;
    if (cost < bestCost) {
      best = tile;
      bestCost = cost;
    }
  }
  return best;
}

/** Of `choices`, the one farthest from `from`. Ties go to the first. */
export function farthestFrom(
  mg: Game,
  from: TileRef,
  choices: readonly TileRef[],
): TileRef {
  let best = choices[0];
  let bestDist = -1;
  for (const tile of choices) {
    const dist = mg.euclideanDistSquared(from, tile);
    if (dist > bestDist) {
      best = tile;
      bestDist = dist;
    }
  }
  return best;
}

/**
 * Where a ship lies at `port`: water of its own within `radius` tiles, so
 * that ships at the same port lie side by side. The same ship always finds
 * the same place there. The port's tile when it has no water around.
 */
export function berthAt(
  mg: Game,
  port: TileRef,
  component: number | null,
  shipId: number,
  radius: number,
): TileRef {
  const random = new PseudoRandom(shipId * 7919 + 17);
  return launchTile(mg, port, component, random, radius);
}

/** Where a carrier lies off `port`: open water close by, never ashore. */
export function roadsteadOff(
  mg: Game,
  port: TileRef,
  component: number | null,
  radius: number,
): TileRef {
  const px = mg.x(port);
  const py = mg.y(port);
  let best: TileRef | null = null;
  let bestCost = Infinity;
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (!mg.isValidCoord(px + dx, py + dy)) continue;
      const tile = mg.ref(px + dx, py + dy);
      if (!mg.isWater(tile)) continue;
      if (component !== null && !mg.hasWaterComponent(tile, component)) {
        continue;
      }
      // Room around it first, then close to the port.
      const room = Math.min(3, mg.magnitude(tile));
      const cost = Math.abs(dx) + Math.abs(dy) - 6 * room;
      if (cost < bestCost) {
        best = tile;
        bestCost = cost;
      }
    }
  }
  return best ?? nearestWater(mg, px, py, component, radius * 2) ?? port;
}

const NARROW_LOOK = 8;
const NARROW_OPEN = 8;

/**
 * Whether the water around `tile` is a river or a creek: hardly any of it but
 * along the banks.
 */
export function isNarrowWater(mg: Game, tile: TileRef): boolean {
  const x = mg.x(tile);
  const y = mg.y(tile);
  let open = 0;
  for (let dy = -NARROW_LOOK; dy <= NARROW_LOOK; dy++) {
    for (let dx = -NARROW_LOOK; dx <= NARROW_LOOK; dx++) {
      if (!mg.isValidCoord(x + dx, y + dy)) continue;
      const at = mg.ref(x + dx, y + dy);
      if (!mg.isWater(at) || mg.isShoreline(at)) continue;
      if (++open >= NARROW_OPEN) return false;
    }
  }
  return true;
}

/** Tiles looked at, at most, for water a ship can sail to. */
const SAIL_MAX = 40_000;

/**
 * The water a ship at `from` reaches first that `barred` does not refuse:
 * `from` itself to begin with. In `closed` water it leaves it by the shortest
 * way, and it never enters any: with nothing better on that side, the first
 * water it meets that is not closed. Null when there is none close by.
 */
export function firstWaterClearOf(
  mg: Game,
  from: TileRef,
  barred: (tile: TileRef) => boolean,
  closed: (tile: TileRef) => boolean,
): TileRef | null {
  const seen = new Set<TileRef>([from]);
  const queue: TileRef[] = [from];
  let open: TileRef | null = null;
  for (let i = 0; i < queue.length && i < SAIL_MAX; i++) {
    const tile = queue[i];
    if (mg.isWater(tile) && !barred(tile)) return tile;
    if (!closed(tile)) open ??= tile;
    else if (open !== null) continue;
    mg.forEachNeighbor(tile, (next) => {
      if (seen.has(next) || !mg.isWater(next)) return;
      seen.add(next);
      queue.push(next);
    });
  }
  return open;
}

const CLEAR_STEP = 8;
const CLEAR_MAX = 160;

/**
 * The closest open water around `from` that `barred` does not refuse, looked
 * for on wider and wider squares; null when there is none.
 */
export function waterClearOf(
  mg: Game,
  from: TileRef,
  component: number | null,
  barred: (tile: TileRef) => boolean,
): TileRef | null {
  const fx = mg.x(from);
  const fy = mg.y(from);
  for (let r = 0; r <= CLEAR_MAX; r += CLEAR_STEP) {
    let best: TileRef | null = null;
    let bestD = Infinity;
    for (let dy = -r; dy <= r; dy += CLEAR_STEP) {
      const edge = Math.abs(dy) === r;
      const step = edge || r === 0 ? CLEAR_STEP : 2 * r;
      for (let dx = -r; dx <= r; dx += step) {
        if (!mg.isValidCoord(fx + dx, fy + dy)) continue;
        const d = dx * dx + dy * dy;
        if (d >= bestD) continue;
        const tile = mg.ref(fx + dx, fy + dy);
        if (!mg.isWater(tile) || mg.isShoreline(tile)) continue;
        if (component !== null && !mg.hasWaterComponent(tile, component)) {
          continue;
        }
        if (barred(tile)) continue;
        best = tile;
        bestD = d;
      }
    }
    if (best !== null) return best;
  }
  return null;
}
