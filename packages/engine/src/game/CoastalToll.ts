import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  COASTAL_STRIP_WIDTH,
  CoastalStrip,
  coastalBatteryRange,
  type CoastSurvey,
  surveyCoast,
} from "@sovnation/engine-lib/game/CoastalBattery";
import type { Game, Player, Unit } from "./Game";

/**
 * SovNation: the water under the guns of the coastal batteries. A battery's
 * zone is a thin strip along the shore its owner holds around it
 * (engine-lib/game/CoastalBattery.ts), the same for its guns, for its toll
 * and for the ships that keep clear of it.
 *
 * The toll: a finished battery is a checkpoint. A foreign ship that sails
 * into its zone earns the battery's owner a little gold
 * (EngineConfig.coastalTollGold), once per passage: zones of one owner that
 * overlap count as one, and a ship that lingers pays nothing more. The ship's
 * owner loses nothing. A submerged submarine slips through unseen.
 *
 * Ships steer around the zones when the detour is short
 * (pathfinding/TollDetour.ts), so a battery only earns where they have no
 * other way: straits and canals.
 */

/** The ships that pay. */
const TOLL_SHIPS: ReadonlySet<UnitType> = new Set([
  UnitType.TradeShip,
  UnitType.TransportShip,
  UnitType.Warship,
  UnitType.AircraftCarrier,
  UnitType.Submarine,
]);

/** A finished battery and the water under its guns. */
export interface TollZone {
  readonly battery: Unit;
  readonly owner: Player;
  /** Where the battery stands. */
  readonly x: number;
  readonly y: number;
  readonly strip: CoastalStrip;
}

/** Where the zones lie. */
export interface TollWaters {
  readonly zones: readonly TollZone[];
  /**
   * The map cut in squares: the zones that reach into each. Most ships sail
   * far from any zone, and learn it from one look here (zonesNear).
   */
  readonly near: ReadonlyMap<number, readonly TollZone[]>;
  readonly squaresAcross: number;
}

/** Side of a square of TollWaters.near, as a power of two (32 tiles). */
const SQUARE_BITS = 5;

const NO_ZONES: readonly TollZone[] = [];

/** The zones that may hold (x, y): none, over most of the seas. */
export function zonesNear(
  { near, squaresAcross }: TollWaters,
  x: number,
  y: number,
): readonly TollZone[] {
  return (
    near.get((y >> SQUARE_BITS) * squaresAcross + (x >> SQUARE_BITS)) ??
    NO_ZONES
  );
}

interface Survey extends TollWaters {
  /** The shore around each battery, whoever holds it, by its tile and range. */
  readonly shores: Map<string, CoastSurvey>;
  readonly terrainVersion: number;
}

const zoneCache = new WeakMap<Game, Survey>();

/** Every finished battery's zone, in the game's unit order. */
export function tollZones(game: Game): readonly TollZone[] {
  return tollWaters(game).zones;
}

/** The zones as the tick found them. */
export function tollWaters(game: Game): TollWaters {
  return zoneCache.get(game) ?? surveyTollWaters(game);
}

/**
 * Reads where the zones lie. Called once, before anything moves in a tick, so
 * that every client reads them at the same moment, a restored game included.
 * A zone is the very same object, and so is the whole, for as long as nothing
 * in it changes: neither its battery nor the shore its owner holds.
 */
export function surveyTollWaters(game: Game): TollWaters {
  const map = game.map();
  const terrainVersion = map.terrainVersion();
  const known = zoneCache.get(game);
  const sameShores = known?.terrainVersion === terrainVersion;
  const shores = new Map<string, CoastSurvey>();
  const zones: TollZone[] = [];
  let changed = known === undefined || !sameShores;
  for (const battery of game.units(UnitType.CoastalBattery)) {
    if (!battery.isActive() || battery.isUnderConstruction()) continue;
    const tile = battery.tile();
    const range = coastalBatteryRange(battery.level());
    const key = `${tile}:${range}`;
    const shore =
      (sameShores ? known?.shores.get(key) : undefined) ??
      surveyCoast(map, tile, range);
    shores.set(key, shore);
    const owner = battery.owner();
    const before = known?.zones[zones.length];
    if (
      before !== undefined &&
      before.battery === battery &&
      before.owner === owner &&
      before.strip.survey === shore &&
      before.strip.isUpToDate(map)
    ) {
      zones.push(before);
      continue;
    }
    changed = true;
    zones.push({
      battery,
      owner,
      x: game.x(tile),
      y: game.y(tile),
      strip: new CoastalStrip(map, shore, owner.smallID()),
    });
  }
  if (known !== undefined && !changed && zones.length === known.zones.length) {
    return known;
  }
  const squaresAcross = (game.width() >> SQUARE_BITS) + 1;
  const next: Survey = {
    zones,
    near: squaresOf(zones, squaresAcross),
    squaresAcross,
    shores,
    terrainVersion,
  };
  zoneCache.set(game, next);
  return next;
}

function squaresOf(
  zones: readonly TollZone[],
  squaresAcross: number,
): Map<number, TollZone[]> {
  const near = new Map<number, TollZone[]>();
  const reach = COASTAL_STRIP_WIDTH;
  for (const zone of zones) {
    const add = (sx: number, sy: number) => {
      const square = sy * squaresAcross + sx;
      const there = near.get(square);
      if (there === undefined) near.set(square, [zone]);
      else if (there[there.length - 1] !== zone) there.push(zone);
    };
    zone.strip.forEachShore((x, y) => {
      const x0 = Math.max(0, x - reach) >> SQUARE_BITS;
      const x1 = Math.min(squaresAcross - 1, (x + reach) >> SQUARE_BITS);
      const y0 = Math.max(0, y - reach) >> SQUARE_BITS;
      const y1 = (y + reach) >> SQUARE_BITS;
      for (let sy = y0; sy <= y1; sy++) {
        for (let sx = x0; sx <= x1; sx++) add(sx, sy);
      }
    });
  }
  return near;
}

/** Whether (x, y) lies in the water under a battery's guns. */
export function inTollZone(zone: TollZone, x: number, y: number): boolean {
  return zone.strip.ringAt(x, y) !== 0;
}

function inWatersOf(
  zones: readonly TollZone[],
  owner: Player,
  x: number,
  y: number,
): boolean {
  for (const zone of zones) {
    if (zone.owner === owner && inTollZone(zone, x, y)) return true;
  }
  return false;
}

/** Whether `owner`'s batteries fire on the ships of `other`. */
function firesOn(owner: Player, other: Player): boolean {
  return owner !== other && owner.canAttackPlayer(other, true);
}

/**
 * Whether `tile` is under the guns of a battery at war with `player`, or
 * within `margin` tiles of such water.
 */
export function underCoastalGuns(
  game: Game,
  player: Player,
  tile: TileRef,
  margin = 0,
): boolean {
  const x = game.x(tile);
  const y = game.y(tile);
  const waters = tollWaters(game);
  const zones = margin > 0 ? waters.zones : zonesNear(waters, x, y);
  for (const zone of zones) {
    if (zone.strip.isNear(x, y, margin) && firesOn(zone.owner, player)) {
      return true;
    }
  }
  return false;
}

/**
 * The battery that has `ship` in its sights: the closest of those at war with
 * it whose water it is in. One gun at a time, however many batteries stand
 * along that coast or face each other across a strait: ten of them close a
 * passage no more than one does.
 */
export function gunOn(game: Game, ship: Unit): Unit | null {
  const tile = ship.tile();
  const x = game.x(tile);
  const y = game.y(tile);
  let best: Unit | null = null;
  let bestDist = Infinity;
  for (const zone of zonesNear(tollWaters(game), x, y)) {
    if (!inTollZone(zone, x, y) || !zone.battery.isActive()) continue;
    const dx = zone.x - x;
    const dy = zone.y - y;
    const dist = dx * dx + dy * dy;
    // Ties go to the first, in the game's unit order.
    if (dist < bestDist && firesOn(zone.owner, ship.owner())) {
      best = zone.battery;
      bestDist = dist;
    }
  }
  return best;
}

/**
 * Called on every unit move: charges the toll when a ship has just entered
 * the waters a foreign battery owner watches.
 */
export function chargeCoastalToll(game: Game, ship: Unit): void {
  if (!TOLL_SHIPS.has(ship.type())) return;
  const waters = tollWaters(game);
  if (waters.zones.length === 0) return;
  if (ship.type() === UnitType.Submarine && !ship.isTargetable()) return;
  const to: TileRef = ship.tile();
  const from: TileRef = ship.lastTile();
  if (from === to) return;
  const shipOwner = ship.owner();
  const tx = game.x(to);
  const ty = game.y(to);
  const zones = zonesNear(waters, tx, ty);
  if (zones.length === 0) return;
  const fx = game.x(from);
  const fy = game.y(from);
  for (let i = 0; i < zones.length; i++) {
    const zone = zones[i];
    if (zone.owner === shipOwner || !inTollZone(zone, tx, ty)) continue;
    // One toll per owner: the first of its zones holding the ship collects.
    let earlier = false;
    for (let j = 0; j < i && !earlier; j++) {
      earlier = zones[j].owner === zone.owner && inTollZone(zones[j], tx, ty);
    }
    if (earlier) continue;
    // Already inside these waters: it paid on the way in.
    if (inWatersOf(zonesNear(waters, fx, fy), zone.owner, fx, fy)) continue;
    zone.owner.addGold(
      game.config().coastalTollGold(zone.owner),
      zone.battery.tile(),
    );
  }
}
