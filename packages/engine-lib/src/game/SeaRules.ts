import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import type { UnitLike } from "@sovnation/engine-api/game/ReadViews";
import { RESOURCE_TYPES } from "./Resources";

/**
 * SovNation: what ships are worth on land and on the trade routes, the same
 * for people and computers. One way of counting them, everywhere: a warship is
 * one, a carrier two, a submarine nothing, as long as it is fit to fight and
 * not on its way to mend.
 */

/** Distance of every measure a ship takes against the land, tiles. */
export const SEA_FIRE_RANGE = 40;
/** A fourth ship adds nothing: a rich fleet must spread out. */
export const SEA_FIRE_MAX_SHIPS = 3;
/**
 * Percent of what a tile costs, in soldiers and in time, by how many more
 * ships the attacker has off that coast than the defender: from three fewer to
 * three more.
 */
const SEA_FIRE_PERCENT = [150, 135, 120, 100, 80, 65, 50] as const;
/** Under this share of its hull a ship counts for nothing: it goes home. */
export const SHIP_SERVICE_HULL = 0.3;

/** The first ship of a kind costs `base`, each one owned adds `step` to the
 *  next, up to `max`. The second and third warships used to cost more than they
 *  ever brought back, and so did the submarines. */
const SHIP_PRICES: Partial<
  Record<UnitType, { base: number; step: number; max: number }>
> = {
  [UnitType.Warship]: { base: 250_000, step: 100_000, max: 1_000_000 },
  [UnitType.Submarine]: { base: 2_000_000, step: 1_000_000, max: 5_000_000 },
  // It opens oceans and stops cities.
  [UnitType.AircraftCarrier]: {
    base: 4_000_000,
    step: 2_000_000,
    max: 10_000_000,
  },
};

/** What the next ship of that kind costs to who owns `owned` of them. */
export function shipPrice(type: UnitType, owned: number): number {
  const price = SHIP_PRICES[type];
  if (price === undefined) throw new Error(`${type} is no ship for sale`);
  return Math.min(price.max, price.base + owned * price.step);
}

/** What a ship of this kind counts for. */
export function shipWeight(type: UnitType): number {
  if (type === UnitType.Warship) return 1;
  return type === UnitType.AircraftCarrier ? 2 : 0;
}

/** Whether a warship or a carrier counts at all, wherever it is. */
export function isShipInService(ship: UnitLike): boolean {
  return (
    ship.isActive() &&
    !ship.isUnderConstruction() &&
    ship.warshipState().state === "patrolling" &&
    ship.health() >= ship.maxHealth() * SHIP_SERVICE_HULL
  );
}

/** What a tile costs to take, in percent, with that many ships off its coast. */
export function seaFirePercent(attackers: number, defenders: number): number {
  const more =
    Math.min(attackers, SEA_FIRE_MAX_SHIPS) -
    Math.min(defenders, SEA_FIRE_MAX_SHIPS);
  return SEA_FIRE_PERCENT[more + SEA_FIRE_MAX_SHIPS];
}

/** The guns of a coast: they fall silent for as long as they are shelled. */
export const COAST_GUNS: ReadonlySet<UnitType> = new Set([
  UnitType.CoastalBattery,
  UnitType.DefensePost,
  UnitType.SAMLauncher,
]);
/**
 * What warships shell on land, the first ones first. Never a city nor a
 * capital.
 */
export const SHORE_TARGETS: readonly UnitType[] = [
  UnitType.CoastalBattery,
  UnitType.DefensePost,
  UnitType.SAMLauncher,
  UnitType.Port,
  UnitType.Airport,
  ...RESOURCE_TYPES,
  UnitType.Factory,
  UnitType.MissileSilo,
  UnitType.Farm,
];
/** Shells it takes to put a level 1 battery out of service, and what each more
 *  level adds: one ship loses against it, two win. */
const SHELLS_BATTERY = 12;
const SHELLS_BATTERY_LEVEL = 6;
/** ...and any other building. */
const SHELLS_BUILDING = 6;
/** They are forgotten this long after the last one (ticks). */
export const SHORE_SHELL_MEMORY_TICKS = 300;
/** A gun is silent this long after the last shell (ticks). */
export const GUN_HOLD_TICKS = 100;
/** Most of a country's buildings ships hold out of service, one at least. */
export const SHIP_OUTAGE_MAX_SHARE = 0.25;
/** Whoever shells the coast is in the sights of its guns this long after. */
export const RETURN_FIRE_TICKS = 100;

/** Shells it takes to put that building out of service. */
export function shellsNeeded(type: UnitType, level: number): number {
  return type === UnitType.CoastalBattery
    ? SHELLS_BATTERY + SHELLS_BATTERY_LEVEL * Math.max(0, level - 1)
    : SHELLS_BUILDING;
}

/** A boat full of soldiers this close to one of its owner's warships is
 *  covered: enemy ships fight that warship first (tiles). */
export const BARGE_COVER_RANGE = 40;

/** Boats of a landing wait this far from the beach, out of its guns' reach,
 *  for the fleet to silence them (tiles). */
export const BARGE_WAIT_RANGE = 54;

/** A landing's ships gather this far from the beach (tiles)... */
export const LANDING_FLEET_DISTANCE = 30;
/** ...and silence the guns this close to it. */
export const LANDING_QUIET_RANGE = 45;
/** Past that long before a beach (ticks), the guns are winning. */
export const LANDING_PATIENCE_TICKS = 900;

/** A hunt: its zone around where it was given, and how far it runs after a
 *  ship (tiles). */
export const HUNT_RANGE = 100;
export const HUNT_CHASE = 130;

/**
 * A submarine this close to a port of a country at war closes it, and to a gun
 * of its coast silences it (tiles)...
 */
export const SUB_CLOSE_RANGE = 36;
/** ...once it has been there that long (ticks), for as long as it stays. It
 *  comes up to do so that long in every SIEGE_CYCLE_TICKS. */
export const SIEGE_TICKS = 100;
export const SIEGE_CYCLE_TICKS = 100;
export const SIEGE_SHOWS_TICKS = 30;
/** A gun of this level is a fortress: it takes two of them. */
const FORTRESS_LEVEL = 6;
/** The ships of a mission wait that long at the most, out of its reach, for a
 *  submarine to silence a gun (ticks). */
export const SIEGE_WAIT_TICKS = 200;

/** How many submarines close that building. */
export function submarinesNeeded(type: UnitType, level: number): number {
  return type === UnitType.CoastalBattery && level >= FORTRESS_LEVEL ? 2 : 1;
}
