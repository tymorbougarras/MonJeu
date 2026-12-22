import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { Game, Unit } from "../../game/Game";

/**
 * SovNation: ships built or ordered together spread out instead of sharing
 * one tile. A batch fans out into formation slots around the spot clicked,
 * and each new ship leaves its port from its own patch of water.
 */

/** Grid steps of the formation, the centre first, then rings outward. */
const SLOTS: ReadonlyArray<readonly [number, number]> = buildSlots(6);

/**
 * The square rings around the centre, each visited in an order that keeps
 * the first few slots of a ring on opposite sides (van der Corput over the
 * ring's cells sorted by angle), so 3 ships make a triangle-ish spread, not
 * a short line.
 */
function buildSlots(rings: number): Array<readonly [number, number]> {
  const out: Array<readonly [number, number]> = [[0, 0]];
  for (let r = 1; r <= rings; r++) {
    const ring: Array<readonly [number, number]> = [];
    for (let dx = -r; dx <= r; dx++) {
      for (let dy = -r; dy <= r; dy++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) === r) ring.push([dx, dy]);
      }
    }
    ring.sort((a, b) => pseudoAngle(a) - pseudoAngle(b));
    const used = new Array<boolean>(ring.length).fill(false);
    for (let k = 0; out.length < 1 + 4 * r * (r + 1) && k < 4096; k++) {
      let i = Math.floor(vanDerCorput(k) * ring.length);
      while (used[i]) i = (i + 1) % ring.length;
      used[i] = true;
      out.push(ring[i]);
    }
  }
  return out;
}

/** A monotonic stand-in for the angle of (dx, dy), in [0, 4). */
function pseudoAngle([dx, dy]: readonly [number, number]): number {
  const p = dx / (Math.abs(dx) + Math.abs(dy));
  return dy < 0 ? 3 + p : 1 - p;
}

function vanDerCorput(k: number): number {
  let v = 0;
  let denom = 1;
  let n = k;
  while (n > 0) {
    denom *= 2;
    v += (n % 2) / denom;
    n = Math.floor(n / 2);
  }
  return v;
}

/** Tiles between two ships of a formation: carriers take more room. */
export function formationSpacing(type: UnitType): number {
  return type === UnitType.AircraftCarrier ? 10 : 6;
}

/** Most formation slots there are; later ships reuse them from the start. */
export const FORMATION_SLOTS = SLOTS.length;

/**
 * The water tile for the `index`-th ship of a formation around `center`,
 * `spacing` tiles apart, on the same sea as `center`. Slot 0 is `center`
 * itself; a slot that falls on land takes the nearest water around it.
 */
export function formationTile(
  mg: Game,
  center: TileRef,
  index: number,
  spacing: number,
): TileRef {
  const component = mg.getWaterComponent(center);
  if (index <= 0) {
    // Sent to the bank of a river or to a coast, it goes to the water there.
    return mg.isWater(center) ? center : (afloat(mg, center) ?? center);
  }
  if (component === null) return center;
  const [dx, dy] = SLOTS[index % SLOTS.length];
  const x = mg.x(center) + dx * spacing;
  const y = mg.y(center) + dy * spacing;
  const found = nearestWater(mg, x, y, component, Math.max(2, spacing - 1));
  return found ?? center;
}

/** How far from a coast the water a ship is meant for may be. */
const AFLOAT_REACH = 6;

/** The water by a tile of land, of the sea that tile belongs to. */
function afloat(mg: Game, tile: TileRef): TileRef | null {
  return nearestWater(
    mg,
    mg.x(tile),
    mg.y(tile),
    mg.getWaterComponent(tile),
    AFLOAT_REACH,
  );
}

/**
 * A ship's station is water. In an older save it may be the land beside it,
 * where the ship lay ashore: it is moved to the water. Whether it was.
 */
export function keepStationAfloat(mg: Game, ship: Unit): boolean {
  const station = ship.warshipState().patrolTile;
  if (station === undefined || !mg.isValidRef(station)) return false;
  if (mg.isWater(station)) return false;
  const water = afloat(mg, station);
  if (water === null) return false;
  ship.updateWarshipState({ patrolTile: water });
  return true;
}

/**
 * Where a new ship built at `port` starts: a random water tile on the
 * port's side of `component` within a few tiles, so ships launched in the
 * same tick don't sit on one tile. Falls back to the port tile.
 */
export function launchTile(
  mg: Game,
  port: TileRef,
  component: number | null,
  random: PseudoRandom,
  radius = 4,
): TileRef {
  const options: TileRef[] = [];
  const px = mg.x(port);
  const py = mg.y(port);
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const x = px + dx;
      const y = py + dy;
      if (!mg.isValidCoord(x, y)) continue;
      const t = mg.ref(x, y);
      if (!mg.isWater(t)) continue;
      if (component !== null && !mg.hasWaterComponent(t, component)) continue;
      options.push(t);
    }
  }
  return options.length === 0 ? port : random.randElement(options);
}

/**
 * The water tile of `component` nearest (x, y) within `radius` (square
 * rings outward), or null. Ties go to the first found, so it is
 * deterministic.
 */
export function nearestWater(
  mg: Game,
  x: number,
  y: number,
  component: number | null,
  radius: number,
): TileRef | null {
  const cx = Math.min(mg.width() - 1, Math.max(0, Math.round(x)));
  const cy = Math.min(mg.height() - 1, Math.max(0, Math.round(y)));
  for (let r = 0; r <= radius; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const tx = cx + dx;
        const ty = cy + dy;
        if (!mg.isValidCoord(tx, ty)) continue;
        const t = mg.ref(tx, ty);
        if (!mg.isWater(t)) continue;
        if (component !== null && !mg.hasWaterComponent(t, component)) {
          continue;
        }
        return t;
      }
    }
  }
  return null;
}

/**
 * A seed for a ship's own random stream: the tick and the unit's id, so
 * two ships built in the same tick never share their patrol waypoints.
 */
export function shipSeed(ticks: number, unitId: number): number {
  return (ticks * 7919 + unitId * 104_729) % 2_147_483_647;
}
