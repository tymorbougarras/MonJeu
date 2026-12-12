/**
 * SovNation coastal battery rules, shared by the engine and the renderer.
 *
 * A battery covers a round zone around it. Inside that zone its owner's
 * coast is walled (drawn as a rampart on the shore tiles), landings on that
 * coast lose COASTAL_WALL_LANDING_LOSS of their troops, and the battery
 * shells enemy ships that come within range.
 */

/** Radius (tiles) of the zone a level-1 battery covers. */
export const COASTAL_BATTERY_BASE_RANGE = 40;
/** Extra radius per level above 1. */
export const COASTAL_BATTERY_RANGE_PER_LEVEL = 8;
/** Ticks between two shells. */
export const COASTAL_BATTERY_RELOAD_TICKS = 25;
/** Share of a landing's troops the wall kills. */
export const COASTAL_WALL_LANDING_LOSS = 0.5;

export function coastalBatteryRange(level: number): number {
  return (
    COASTAL_BATTERY_BASE_RANGE +
    COASTAL_BATTERY_RANGE_PER_LEVEL * Math.max(0, level - 1)
  );
}
