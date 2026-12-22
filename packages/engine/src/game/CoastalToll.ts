import type { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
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
  readonly tile: TileRef;
  readonly x: number;
  readonly y: number;
  readonly range: number;
  readonly strip: CoastalStrip;
}

/** Where the zones lie. */
export interface TollWaters {
  readonly zones: readonly TollZone[];
  /**
   * The map cut in squares: the zones that may reach into each, whatever
   * stretch of the shore their owner holds today. Most ships sail far from any
   * zone, and learn it from one look here (zonesNear).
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
  readonly near: Map<number, TollZone[]>;
  readonly byBattery: Map<Unit, TollZone>;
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
  const turned = game.takeTurnedShore();
  const cached = zoneCache.get(game);
  const known = cached?.terrainVersion === terrainVersion ? cached : undefined;
  const zones: TollZone[] = [];
  // The zones whose owner lost or won a stretch of shore: before, after.
  const redrawn: [TollZone, TollZone][] = [];
  let moved = known === undefined;
  for (const battery of game.units(UnitType.CoastalBattery)) {
    if (!battery.isActive() || battery.isUnderConstruction()) continue;
    const tile = battery.tile();
    const range = coastalBatteryRange(battery.level());
    const owner = battery.owner();
    const found = known?.byBattery.get(battery);
    const before =
      found !== undefined && found.tile === tile && found.range === range
        ? found
        : undefined;
    if (known !== undefined && before !== known.zones[zones.length]) {
      moved = true;
    }
    if (
      before !== undefined &&
      before.owner === owner &&
      before.strip.isUpToDate(map, turned)
    ) {
      zones.push(before);
      continue;
    }
    const shore = before?.strip.survey ?? surveyCoast(map, tile, range);
    const after: TollZone = {
      battery,
      owner,
      tile,
      x: game.x(tile),
      y: game.y(tile),
      range,
      strip: new CoastalStrip(map, shore, owner.smallID()),
    };
    zones.push(after);
    if (before === undefined) moved = true;
    else redrawn.push([before, after]);
  }
  if (known !== undefined && !moved && zones.length === known.zones.length) {
    if (redrawn.length === 0) return known;
    // The same batteries along the same shores: each takes its old place.
    const { near, byBattery, squaresAcross } = known;
    for (const [before, after] of redrawn) {
      byBattery.set(after.battery, after);
      for (const square of squaresAlong(
        map,
        after.strip.survey,
        squaresAcross,
      )) {
        const there = near.get(square)!;
        there[there.indexOf(before)] = after;
      }
    }
    const next = { zones, near, squaresAcross, byBattery, terrainVersion };
    zoneCache.set(game, next);
    return next;
  }
  const squaresAcross = (game.width() >> SQUARE_BITS) + 1;
  const next: Survey = {
    zones,
    near: squaresOf(map, zones, squaresAcross),
    squaresAcross,
    byBattery: new Map(zones.map((zone) => [zone.battery, zone])),
    terrainVersion,
  };
  zoneCache.set(game, next);
  return next;
}

function squaresOf(
  map: GameMap,
  zones: readonly TollZone[],
  squaresAcross: number,
): Map<number, TollZone[]> {
  const near = new Map<number, TollZone[]>();
  for (const zone of zones) {
    for (const square of squaresAlong(map, zone.strip.survey, squaresAcross)) {
      const there = near.get(square);
      if (there === undefined) near.set(square, [zone]);
      else there.push(zone);
    }
  }
  return near;
}

const squaresMemo = new WeakMap<CoastSurvey, readonly number[]>();

/** The squares that the water along a shore reaches into, each once. */
function squaresAlong(
  map: GameMap,
  shore: CoastSurvey,
  squaresAcross: number,
): readonly number[] {
  const known = squaresMemo.get(shore);
  if (known !== undefined) return known;
  const { minX, minY, w, h, tiles } = shore;
  const reach = COASTAL_STRIP_WIDTH;
  const squares = new Set<number>();
  for (const tile of tiles) {
    const x = map.x(tile);
    const y = map.y(tile);
    const x0 = Math.max(minX, x - reach) >> SQUARE_BITS;
    const x1 = Math.min(minX + w - 1, x + reach) >> SQUARE_BITS;
    const y0 = Math.max(minY, y - reach) >> SQUARE_BITS;
    const y1 = Math.min(minY + h - 1, y + reach) >> SQUARE_BITS;
    for (let sy = y0; sy <= y1; sy++) {
      for (let sx = x0; sx <= x1; sx++) squares.add(sy * squaresAcross + sx);
    }
  }
  const out = [...squares];
  squaresMemo.set(shore, out);
  return out;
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
