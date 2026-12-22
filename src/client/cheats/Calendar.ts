/**
 * The calendar of the test panel: what month of the game's year it is, and
 * how far to move the seasons (Seasons.ts) for another one.
 */

import type { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { harvestOf, HARVESTS } from "@sovnation/engine-lib/game/Harvest";
import {
  YEAR_TICKS,
  yearAt,
  yearTickAt,
} from "@sovnation/engine-lib/game/Seasons";
import { lonLatToTile } from "@sovnation/engine-lib/game/WorldEvents";
import { GoToPositionEvent } from "../TransformHandler";
import type { CheatDesk } from "./CheatDesk";

export const YEAR_SEASONS = ["spring", "summer", "autumn", "winter"] as const;
export type YearSeason = (typeof YEAR_SEASONS)[number];

/** The month each is best seen in, in the north: 0 is January. */
export const HEART: Readonly<Record<YearSeason, number>> = {
  spring: 3,
  summer: 6,
  autumn: 9,
  winter: 0,
};

/** The season of a month, in the north of the Earth. */
export function seasonOf(month: number): YearSeason {
  return YEAR_SEASONS[Math.floor(((month + 10) % 12) / 3)];
}

/** 0..11: the month at this tick of a game. */
export function monthAt(ticks: number, shift: number): number {
  return Math.floor(yearAt(ticks, shift) * 12);
}

/** Ticks to move the calendar by, for the middle of that month to be now. */
export function shiftTo(month: number, ticks: number): number {
  return shiftToTick(Math.round(((month + 0.5) / 12) * YEAR_TICKS), ticks);
}

/** The same for a tick of the year. */
function shiftToTick(there: number, ticks: number): number {
  return (there - yearTickAt(ticks) + YEAR_TICKS) % YEAR_TICKS;
}

/** What the year brings at its own time, whatever the weather does. */
export const MOMENTS = ["monsoon", "amazon", "harvest"] as const;
export type Moment = (typeof MOMENTS)[number];

/** The rains at their highest, and where they are best seen: the mouths of
 *  the Ganges, and the middle of the Amazon. */
const RAINS = {
  monsoon: { yearTick: 6_500, lon: 89.5, lat: 24 },
  amazon: { yearTick: 4_250, lon: -60, lat: -3 },
} as const;
/** The harvest is announced on its first tick: this long before it, for the
 *  engine to get there first even when the game runs fast. */
const EVE = 20;

/** Ticks to move the calendar by for that moment to be now. The harvest is
 *  the one of the farms around `home`. */
export function shiftToMoment(
  map: GameMap,
  moment: Moment,
  ticks: number,
  home: TileRef,
): number {
  const there =
    moment === "harvest"
      ? HARVESTS[harvestOf(map, home)] - EVE
      : RAINS[moment].yearTick;
  return shiftToTick(there, ticks);
}

/** Turns the calendar to it, and the camera to where it is seen. */
export function turnToMoment(
  desk: CheatDesk,
  moment: Moment,
  done: string,
): void {
  const { game, place } = desk;
  if (moment !== "harvest") {
    const at = lonLatToTile(game, RAINS[moment].lon, RAINS[moment].lat);
    place.eventBus.emit(new GoToPositionEvent(game.x(at), game.y(at)));
  }
  const seasonShift = shiftToMoment(game, moment, game.ticks(), homeOf(desk));
  desk.setRules({ ...desk.cheats, seasonShift }, done);
}

/** The first farm of the player, or the middle of the country. */
function homeOf(desk: CheatDesk): TileRef {
  const { game } = desk;
  const me = desk.me();
  const farm = me?.units(UnitType.Farm)[0];
  if (farm !== undefined) return farm.tile();
  const name = me?.nameLocation();
  const [x, y] = [Math.round(name?.x ?? 0), Math.round(name?.y ?? 0)];
  return game.isValidCoord(x, y) ? game.ref(x, y) : 0;
}

export function monthName(month: number): string {
  const lang = document.documentElement.lang || "en";
  return new Intl.DateTimeFormat(lang, {
    month: "long",
    timeZone: "UTC",
  }).format(Date.UTC(2000, month, 15));
}

export function turnCalendar(
  desk: CheatDesk,
  month: number,
  done: string,
): void {
  const seasonShift = shiftTo(month, desk.game.ticks());
  desk.setRules({ ...desk.cheats, seasonShift }, done);
}
