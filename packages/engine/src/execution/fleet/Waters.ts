import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  COASTAL_STRIP_WIDTH,
  coastalBatteryRange,
} from "@sovnation/engine-lib/game/CoastalBattery";
import {
  LANDING_FLEET_DISTANCE,
  LANDING_QUIET_RANGE,
  SEA_FIRE_RANGE,
  SHORE_TARGETS,
} from "@sovnation/engine-lib/game/SeaRules";
import { fightingFront, toFrontSquared } from "../../game/FightingFront";
import type { FleetMission } from "../../game/Fleet";
import type { Game, Player, Unit } from "../../game/Game";
import { isSheltered } from "../strike/Strike";
import { nearestWater } from "../utils/NavalFormation";

/** SovNation: where the ships of a mission are the most useful. */

/** Ships lie where the water is at least this deep: no river, no creek. */
const OPEN_DEPTH = 2;
/** The places looked at are this far apart (tiles). */
const GRID = 6;
/** ...and moved to the nearest water within that of them. */
const GRID_SNAP = 2;
/** What a new place must reach against the old one: no going back and forth. */
const WORTH_MOVING = 1.2;
/** How far from what it shells a fleet lies, short of its guns' range. */
const SHELLING_DISTANCE = SEA_FIRE_RANGE - 6;

export function isOpenWater(
  mg: Game,
  tile: TileRef,
  sea: number | null,
): boolean {
  return (
    mg.isWater(tile) &&
    mg.magnitude(tile) >= OPEN_DEPTH &&
    !mg.isClosedWater(tile) &&
    !mg.isIcebound(tile) &&
    (sea === null || mg.hasWaterComponent(tile, sea))
  );
}

/** The open water nearest `tile`, up to `reach` tiles away, or null. */
export function openWaterNear(
  mg: Game,
  tile: TileRef,
  sea: number | null,
  reach: number,
): TileRef | null {
  const x0 = mg.x(tile);
  const y0 = mg.y(tile);
  let best: TileRef | null = null;
  let bestD = Infinity;
  for (let r = 0; r <= reach; r += 2) {
    // Nothing further out can be nearer than what a ring already holds.
    if (best !== null && r * r > bestD) break;
    for (let k = -r; k <= r; k += 2) {
      for (const [dx, dy] of [
        [k, -r],
        [k, r],
        [-r, k],
        [r, k],
      ]) {
        if (!mg.isValidCoord(x0 + dx, y0 + dy)) continue;
        const d = dx * dx + dy * dy;
        if (d >= bestD || d > reach * reach) continue;
        const at = mg.ref(x0 + dx, y0 + dy);
        if (!isOpenWater(mg, at, sea)) continue;
        best = at;
        bestD = d;
      }
    }
  }
  return best;
}

/**
 * The open water from which the most of `spots` are within `reach`, or null.
 * It is `now` as long as nothing else is clearly better, then the closest to
 * it. The first of `spots` counts double.
 */
export function bestCover(
  mg: Game,
  spots: readonly TileRef[],
  sea: number | null,
  now: TileRef,
  reach = SHELLING_DISTANCE,
): TileRef | null {
  const covers = new Map<number, number>();
  const across = Math.ceil(mg.width() / GRID) + 1;
  const r2 = reach * reach;
  spots.forEach((spot, i) => {
    const x = mg.x(spot);
    const y = mg.y(spot);
    for (let gy = Math.ceil((y - reach) / GRID); gy * GRID <= y + reach; gy++) {
      for (
        let gx = Math.ceil((x - reach) / GRID);
        gx * GRID <= x + reach;
        gx++
      ) {
        const dx = gx * GRID - x;
        const dy = gy * GRID - y;
        if (dx * dx + dy * dy > r2 || gx < 0 || gy < 0) continue;
        const cell = gy * across + gx;
        covers.set(cell, (covers.get(cell) ?? 0) + (i === 0 ? 2 : 1));
      }
    }
  });
  const nx = mg.x(now);
  const ny = mg.y(now);
  const ranked = [...covers].map(([cell, count]) => {
    const x = (cell % across) * GRID;
    const y = Math.floor(cell / across) * GRID;
    return { x, y, count, d: (x - nx) ** 2 + (y - ny) ** 2 };
  });
  ranked.sort((a, b) => b.count - a.count || a.d - b.d || a.y - b.y);
  let held = 0;
  if (isOpenWater(mg, now, sea)) {
    spots.forEach((spot, i) => {
      if (mg.euclideanDistSquared(spot, now) <= r2) held += i === 0 ? 2 : 1;
    });
  }
  for (const { x, y, count } of ranked) {
    if (held > 0 && count < held * WORTH_MOVING) return now;
    const at = nearestWater(mg, x, y, sea, GRID_SNAP);
    if (at !== null && isOpenWater(mg, at, sea)) return at;
  }
  return held > 0 ? now : null;
}

/**
 * Where the ships that support the army against `foe` go: off the ground it is
 * fighting over, or, where the sea is too far, off what they can shell the
 * closest to it.
 */
export function supportPlace(
  mg: Game,
  mission: FleetMission,
  owner: Player,
  foe: Player,
  sea: number | null,
  /** Asked from outside a tick: leaves no trace. */
  peek = false,
): TileRef | null {
  const front = fightingFront(mg, owner, foe, peek);
  const now = mission.holdsOff?.goal ?? mission.place;
  if (front.length > 0) {
    const place = bestCover(mg, front, sea, now);
    if (place !== null) return place;
  }
  if (isShellingFrom(mg, foe, now)) return now;
  const near = (tile: TileRef) =>
    front.length > 0
      ? toFrontSquared(mg, front, tile)
      : mg.euclideanDistSquared(tile, mission.tile);
  const targets = foe
    .units(SHORE_TARGETS)
    .filter((u) => isWorthGoing(mg, u))
    .map((unit) => ({ unit, d: near(unit.tile()) }))
    .sort((a, b) => a.d - b.d || a.unit.id() - b.unit.id());
  for (const { unit } of targets) {
    const at = openWaterNear(mg, unit.tile(), sea, SHELLING_DISTANCE);
    if (at !== null) return at;
  }
  return null;
}

function isWorthGoing(mg: Game, building: Unit): boolean {
  return (
    building.isActive() &&
    !building.isUnderConstruction() &&
    !isSheltered(mg, building)
  );
}

/** Whether ships at `place` still have something of `foe` to shell. */
function isShellingFrom(mg: Game, foe: Player, place: TileRef): boolean {
  return mg.anyUnitNearby(
    place,
    SHELLING_DISTANCE + 2,
    SHORE_TARGETS,
    (u) => u.owner() === foe && isWorthGoing(mg, u),
  );
}

/**
 * Where the ships of a landing on `beach` gather, with its `guns` in reach:
 * close to the beach when they all are from there, else further out.
 */
export function landingPlace(
  mg: Game,
  beach: TileRef,
  guns: readonly Unit[],
  sea: number | null,
  now: TileRef,
): TileRef | null {
  const spots = [beach, ...guns.map((g) => g.tile())];
  const close = bestCover(mg, spots, sea, now, LANDING_FLEET_DISTANCE);
  if (
    close !== null &&
    spots.every(
      (t) => mg.euclideanDistSquared(t, close) <= SHELLING_DISTANCE ** 2,
    )
  ) {
    return close;
  }
  return (
    bestCover(mg, spots, sea, now, SHELLING_DISTANCE + 3) ??
    close ??
    openWaterNear(mg, beach, sea, SHELLING_DISTANCE)
  );
}

/** The guns of `foe` in service that fire at the boats bound for `beach`. */
export function gunsCovering(mg: Game, foe: Player, beach: TileRef): Unit[] {
  return foe.units(UnitType.CoastalBattery).filter((gun) => {
    if (!gun.isActive() || gun.isUnderConstruction()) return false;
    const reach = Math.min(
      LANDING_QUIET_RANGE,
      coastalBatteryRange(gun.level()) + COASTAL_STRIP_WIDTH,
    );
    return mg.euclideanDistSquared(gun.tile(), beach) <= reach * reach;
  });
}
