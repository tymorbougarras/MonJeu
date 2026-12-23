import { yearAt } from "@sovnation/engine-lib/game/Seasons";

/** 0..11: the month at this tick of a game (Seasons.ts). */
export function monthAt(ticks: number, shift: number): number {
  return Math.floor(yearAt(ticks, shift) * 12);
}

/** The names already asked for: working one out is slow, and they are shown
 *  again and again. */
const NAMES = new Map<string, string>();

/** Its name in the language of the page. */
export function monthName(
  month: number,
  length: "long" | "short" = "long",
): string {
  const lang = document.documentElement.lang || "en";
  const key = `${lang} ${length} ${month}`;
  let name = NAMES.get(key);
  if (name === undefined) {
    name = new Intl.DateTimeFormat(lang, {
      month: length,
      timeZone: "UTC",
    }).format(Date.UTC(2000, month, 15));
    NAMES.set(key, name);
  }
  return name;
}
