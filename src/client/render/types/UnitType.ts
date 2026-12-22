/**
 * Canonical unit type string constants.
 *
 * These match the strings the upstream game sends in UnitEventUpdate.unitType.
 * Use these instead of raw string literals to prevent typos and enable
 * find-all-references.
 */

// ---------------------------------------------------------------------------
// Individual unit type constants
// ---------------------------------------------------------------------------

// Mobile units
export const UT_TRANSPORT = "Transport" as const;
export const UT_TRADE_SHIP = "Trade Ship" as const;
export const UT_WARSHIP = "Warship" as const;
export const UT_ATOM_BOMB = "Atom Bomb" as const;
export const UT_HYDROGEN_BOMB = "Hydrogen Bomb" as const;
export const UT_MIRV = "MIRV" as const;
export const UT_SAM_MISSILE = "SAMMissile" as const;
export const UT_SHELL = "Shell" as const;
export const UT_MIRV_WARHEAD = "MIRV Warhead" as const;
export const UT_TRAIN = "Train" as const;
// SovNation
export const UT_ARMY = "Army" as const;
export const UT_AIRCRAFT_CARRIER = "Aircraft Carrier" as const;
export const UT_SUBMARINE = "Submarine" as const;
export const UT_CARGO_PLANE = "Cargo Plane" as const;
export const UT_FIGHTER_JET = "Fighter Jet" as const;
export const UT_TRANSPORT_PLANE = "Transport Plane" as const;
export const UT_BOMBER = "Bomber" as const;
export const UT_CRUISE_MISSILE = "Cruise Missile" as const;
export const UT_EMP_MISSILE = "EMP Missile" as const;
export const UT_AIRPORT = "Airport" as const;

// Structures
export const UT_CITY = "City" as const;
export const UT_PORT = "Port" as const;
export const UT_FACTORY = "Factory" as const;
export const UT_DEFENSE_POST = "Defense Post" as const;
export const UT_SAM_LAUNCHER = "SAM Launcher" as const;
export const UT_MISSILE_SILO = "Missile Silo" as const;
// SovNation structures
export const UT_FARM = "Farm" as const;
export const UT_COASTAL_BATTERY = "Coastal Battery" as const;
export const UT_OIL_WELL = "Oil Well" as const;
export const UT_GAS_FIELD = "Gas Field" as const;
export const UT_GOLD_MINE = "Gold Mine" as const;
export const UT_GRAIN_FIELDS = "Grain Fields" as const;
export const UT_PLANTATION = "Plantation" as const;
export const UT_FISHERY = "Fishery" as const;
export const UT_RARE_EARTH_MINE = "Rare Earth Mine" as const;
export const UT_LUMBER_CAMP = "Lumber Camp" as const;
export const UT_URANIUM_MINE = "Uranium Mine" as const;

/** SovNation's regional resource sites, in the structure atlas's order. */
export const RESOURCE_SITE_TYPES = [
  UT_OIL_WELL,
  UT_GAS_FIELD,
  UT_GOLD_MINE,
  UT_GRAIN_FIELDS,
  UT_PLANTATION,
  UT_FISHERY,
  UT_RARE_EARTH_MINE,
  UT_LUMBER_CAMP,
  UT_URANIUM_MINE,
] as const;

// ---------------------------------------------------------------------------
// Derived sets
// ---------------------------------------------------------------------------

export const STRUCTURE_TYPES: ReadonlySet<string> = new Set([
  UT_CITY,
  UT_PORT,
  UT_FACTORY,
  UT_DEFENSE_POST,
  UT_SAM_LAUNCHER,
  UT_MISSILE_SILO,
  UT_AIRPORT,
  UT_FARM,
  UT_COASTAL_BATTERY,
  ...RESOURCE_SITE_TYPES,
]);

export const NUKE_TYPES: ReadonlySet<string> = new Set([
  UT_ATOM_BOMB,
  UT_HYDROGEN_BOMB,
  UT_MIRV,
]);

/** Nuke types whose rendered position is interpolated lastPos→pos each render
 *  frame (UnitPass). Their trails stamp only up to lastPos so the tail never
 *  leads the smoothly-moving missile. */
export const SMOOTHED_NUKE_TYPES: ReadonlySet<string> = new Set([
  UT_ATOM_BOMB,
  UT_HYDROGEN_BOMB,
  UT_MIRV,
  UT_MIRV_WARHEAD,
]);

/** Units that leave a trail on the map (TrailManager). */
export const TRAIL_TYPES: ReadonlySet<string> = new Set([
  UT_TRANSPORT,
  UT_ATOM_BOMB,
  UT_HYDROGEN_BOMB,
  UT_MIRV,
  UT_MIRV_WARHEAD,
]);

/** Blast radii (in tiles) matching upstream DefaultConfig.nukeMagnitudes(). */
export const NUKE_MAGNITUDES: Readonly<
  Record<string, { inner: number; outer: number }>
> = {
  [UT_ATOM_BOMB]: { inner: 12, outer: 30 },
  [UT_HYDROGEN_BOMB]: { inner: 80, outer: 100 },
  [UT_MIRV_WARHEAD]: { inner: 12, outer: 18 },
};

// ---------------------------------------------------------------------------
// Ordered lists (atlas column order — used by GPU passes + header)
// ---------------------------------------------------------------------------

/** All unit type strings in the canonical order used by RendererConfig.unitTypes. */
export const ALL_UNIT_TYPES = [
  UT_TRANSPORT,
  UT_TRADE_SHIP,
  UT_WARSHIP,
  UT_ATOM_BOMB,
  UT_HYDROGEN_BOMB,
  UT_MIRV,
  UT_SAM_MISSILE,
  UT_SHELL,
  UT_MIRV_WARHEAD,
  UT_CITY,
  UT_PORT,
  UT_FACTORY,
  UT_DEFENSE_POST,
  UT_SAM_LAUNCHER,
  UT_MISSILE_SILO,
  UT_TRAIN,
  UT_ARMY,
  UT_AIRCRAFT_CARRIER,
  UT_SUBMARINE,
  UT_CARGO_PLANE,
  UT_FIGHTER_JET,
  UT_TRANSPORT_PLANE,
  UT_BOMBER,
  UT_CRUISE_MISSILE,
  UT_AIRPORT,
  UT_FARM,
  UT_COASTAL_BATTERY,
  ...RESOURCE_SITE_TYPES,
  UT_EMP_MISSILE,
] as const;
