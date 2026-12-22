/**
 * The calendar of the test panel: what month of the game's year it is, and
 * how far to move the seasons (Seasons.ts) for another one.
 */

import {
  YEAR_TICKS,
  yearAt,
  yearTickAt,
} from "@sovnation/engine-lib/game/Seasons";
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
  const there = Math.round(((month + 0.5) / 12) * YEAR_TICKS);
  return (there - yearTickAt(ticks) + YEAR_TICKS) % YEAR_TICKS;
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
