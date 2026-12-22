import { yearAt } from "@sovnation/engine-lib/game/Seasons";

/** 0..11: the month at this tick of a game (Seasons.ts). */
export function monthAt(ticks: number, shift: number): number {
  return Math.floor(yearAt(ticks, shift) * 12);
}

/** Its name in the language of the page. */
export function monthName(
  month: number,
  length: "long" | "short" = "long",
): string {
  const lang = document.documentElement.lang || "en";
  return new Intl.DateTimeFormat(lang, {
    month: length,
    timeZone: "UTC",
  }).format(Date.UTC(2000, month, 15));
}
