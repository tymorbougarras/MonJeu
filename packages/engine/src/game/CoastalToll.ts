import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { coastalBatteryRange } from "@sovnation/engine-lib/game/CoastalBattery";
import type { Game, Player, Unit } from "./Game";

/**
 * SovNation coastal toll: a finished coastal battery is a checkpoint. A
 * foreign ship that sails into its zone earns the battery's owner a little
 * gold (EngineConfig.coastalTollGold), once per passage: zones of one owner
 * that overlap count as one, and a ship that lingers pays nothing more. The
 * ship's owner loses nothing. A submerged submarine slips through unseen.
 *
 * Automated ships (trade ships, the AI's landings) steer around the zones
 * when the detour is short (pathfinding/TollDetour.ts), so a battery only
 * earns where ships have no other way: straits and canals.
 */

/** The ships that pay. */
const TOLL_SHIPS: ReadonlySet<UnitType> = new Set([
  UnitType.TradeShip,
  UnitType.TransportShip,
  UnitType.Warship,
  UnitType.AircraftCarrier,
  UnitType.Submarine,
]);

/** A finished battery's zone. */
export interface TollZone {
  readonly battery: Unit;
  readonly owner: Player;
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly r2: number;
}

/** Where the zones lie. */
export interface TollWaters {
  tick: number;
  readonly zones: readonly TollZone[];
  /**
   * The map cut in squares: 1 where a zone may reach. Most ships sail far
   * from any zone, and learn it from one look here (mayBeTolled).
   */
  readonly near: Uint8Array;
  readonly squaresAcross: number;
}

/** Side of a square of TollWaters.near, as a power of two (32 tiles). */
const SQUARE_BITS = 5;

/** False where no zone reaches (x, y); true where one may. */
export function mayBeTolled(
  { near, squaresAcross }: TollWaters,
  x: number,
  y: number,
): boolean {
  return near[(y >> SQUARE_BITS) * squaresAcross + (x >> SQUARE_BITS)] === 1;
}

const zoneCache = new WeakMap<Game, TollWaters>();

/**
 * Every finished battery's zone, in the game's unit order. Read once per
 * tick: batteries only change between moves in rare cases (a build that
 * completes, a capture), and every client sees them in the same order. The
 * very same list comes back for as long as nothing in it changes.
 */
export function tollZones(game: Game): readonly TollZone[] {
  return tollWaters(game).zones;
}

function sameZones(a: readonly TollZone[], b: readonly TollZone[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const p = a[i];
    const q = b[i];
    if (
      p.battery !== q.battery ||
      p.owner !== q.owner ||
      p.r !== q.r ||
      p.x !== q.x ||
      p.y !== q.y
    ) {
      return false;
    }
  }
  return true;
}

export function tollWaters(game: Game): TollWaters {
  const tick = game.ticks();
  const cached = zoneCache.get(game);
  if (cached !== undefined && cached.tick === tick) return cached;
  const zones: TollZone[] = [];
  for (const battery of game.units(UnitType.CoastalBattery)) {
    if (!battery.isActive() || battery.isUnderConstruction()) continue;
    const r = coastalBatteryRange(battery.level());
    const tile = battery.tile();
    zones.push({
      battery,
      owner: battery.owner(),
      x: game.x(tile),
      y: game.y(tile),
      r,
      r2: r * r,
    });
  }
  if (cached !== undefined && sameZones(cached.zones, zones)) {
    cached.tick = tick;
    return cached;
  }
  const squaresAcross = (game.width() >> SQUARE_BITS) + 1;
  const squaresDown = (game.height() >> SQUARE_BITS) + 1;
  const near = new Uint8Array(squaresAcross * squaresDown);
  for (const { x, y, r } of zones) {
    const x0 = Math.max(0, x - r) >> SQUARE_BITS;
    const x1 = Math.min(game.width() - 1, x + r) >> SQUARE_BITS;
    const y0 = Math.max(0, y - r) >> SQUARE_BITS;
    const y1 = Math.min(game.height() - 1, y + r) >> SQUARE_BITS;
    for (let sy = y0; sy <= y1; sy++) {
      near.fill(1, sy * squaresAcross + x0, sy * squaresAcross + x1 + 1);
    }
  }
  const next = { tick, zones, near, squaresAcross };
  zoneCache.set(game, next);
  return next;
}

export function inTollZone(zone: TollZone, x: number, y: number): boolean {
  const dx = x - zone.x;
  const dy = y - zone.y;
  return dx * dx + dy * dy <= zone.r2;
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

/** Whether a battery at war with `player` reaches `tile`, give or take `margin`. */
export function underCoastalGuns(
  game: Game,
  player: Player,
  tile: TileRef,
  margin = 0,
): boolean {
  const x = game.x(tile);
  const y = game.y(tile);
  const waters = tollWaters(game);
  if (margin === 0 && !mayBeTolled(waters, x, y)) return false;
  for (const zone of waters.zones) {
    const dx = x - zone.x;
    const dy = y - zone.y;
    const reach = zone.r + margin;
    if (
      dx * dx + dy * dy <= reach * reach &&
      zone.owner !== player &&
      zone.owner.canAttackPlayer(player, true)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Called on every unit move: charges the toll when a ship has just entered
 * the waters a foreign battery owner watches.
 */
export function chargeCoastalToll(game: Game, ship: Unit): void {
  if (!TOLL_SHIPS.has(ship.type())) return;
  const waters = tollWaters(game);
  const { zones } = waters;
  if (zones.length === 0) return;
  if (ship.type() === UnitType.Submarine && !ship.isTargetable()) return;
  const to: TileRef = ship.tile();
  const from: TileRef = ship.lastTile();
  if (from === to) return;
  const shipOwner = ship.owner();
  const tx = game.x(to);
  const ty = game.y(to);
  if (!mayBeTolled(waters, tx, ty)) return;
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
    if (inWatersOf(zones, zone.owner, fx, fy)) continue;
    zone.owner.addGold(
      game.config().coastalTollGold(zone.owner),
      zone.battery.tile(),
    );
  }
}
