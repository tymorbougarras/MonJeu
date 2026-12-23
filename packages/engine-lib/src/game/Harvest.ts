import type { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import { Monsoon, riversOf } from "./Rivers";
import { climateOf, YEAR_TICKS, yearTickAt } from "./Seasons";

/**
 * SovNation: every farm brings in its harvest once a year, at the end of the
 * summer of its half of the Earth, or after the rains where a monsoon feeds
 * it. Whoever holds the farm that day is paid. A drought, a flood, a fire or
 * locusts that come over it while the harvest grows ruin it for the year.
 */

/** What a level of a farm brings in. */
export const HARVEST_GOLD = 50_000;
/** The harvest of a region lasts a month, a farm after the other. */
export const HARVEST_TICKS = 1_000;
/** It grows for the three months before. */
export const GROWING_TICKS = 3_000;

/** Where a harvest is brought in, by its first day (tick of the year). */
export const HARVESTS: readonly number[] = [
  // Mid-August, north of the equator.
  7_500,
  // Mid-February, south of it.
  1_500,
  // Early October: the rice of the monsoon.
  9_000,
];

/** Which of HARVESTS a farm at `tile` belongs to. */
export function harvestOf(map: GameMap, tile: TileRef): number {
  const rivers = riversOf(map);
  if (rivers.monsoonAt(tile) === Monsoon.Asia) return 2;
  return map.y(tile) >> 1 < climateOf(map).equator ? 0 : 1;
}

/** The tick of the year that farm is harvested on. */
export function harvestDay(map: GameMap, tile: TileRef, farm: number): number {
  // Spread over the month, in no order anyone could notice.
  const turn = (Math.imul(farm, 0x9e3779b1) >>> 0) % HARVEST_TICKS;
  return HARVESTS[harvestOf(map, tile)] + turn;
}

/** Whether what grows at a farm harvested on `day` can still be ruined. */
export function isGrowing(day: number, ticks: number, shift = 0): boolean {
  const left = day - yearTickAt(ticks, shift);
  return (left < 0 ? left + YEAR_TICKS : left) <= GROWING_TICKS && left !== 0;
}
