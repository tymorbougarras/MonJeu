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

interface ZoneCache {
  tick: number;
  zones: TollZone[];
}

const zoneCache = new WeakMap<Game, ZoneCache>();

/**
 * Every finished battery's zone, in the game's unit order. Read once per
 * tick: batteries only change between moves in rare cases (a build that
 * completes, a capture), and every client sees them in the same order.
 */
export function tollZones(game: Game): readonly TollZone[] {
  const tick = game.ticks();
  const cached = zoneCache.get(game);
  if (cached !== undefined && cached.tick === tick) return cached.zones;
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
  zoneCache.set(game, { tick, zones });
  return zones;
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

/**
 * Called on every unit move: charges the toll when a ship has just entered
 * the waters a foreign battery owner watches.
 */
export function chargeCoastalToll(game: Game, ship: Unit): void {
  if (!TOLL_SHIPS.has(ship.type())) return;
  const zones = tollZones(game);
  if (zones.length === 0) return;
  if (ship.type() === UnitType.Submarine && !ship.isTargetable()) return;
  const to: TileRef = ship.tile();
  const from: TileRef = ship.lastTile();
  if (from === to) return;
  const shipOwner = ship.owner();
  const tx = game.x(to);
  const ty = game.y(to);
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
