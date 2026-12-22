/**
 * Auroras — the curtains of light over the far north and the far south, in
 * the winter of each, where it is night. A pure sum of the game's time, like
 * Weather.ts.
 */

import { winterAt } from "@sovnation/engine-lib/game/Seasons";
import { Dice, dice } from "../places/Dice";
import { type Daylight, lightAt } from "../utils/SunPosition";
import { type Calendar, yearOf } from "./Climate";

export interface Aurora {
  /** Middle, tiles. */
  x: number;
  y: number;
  /** Half its length, tiles. */
  readonly wide: number;
  /** Its own folds. */
  readonly folds: number;
  /** 0..1 */
  strength: number;
}

/** The ovals they stand on: latitude, how many berths along each. */
const OVALS: readonly { lat: number; berths: number }[] = [
  { lat: 66, berths: 4 },
  { lat: -58, berths: 2 },
];
const LASTS = 80;
const REST = 45;
const GROWS = 12;
/** How deep in winter before the first one is seen, 0..1. */
const WINTER = 0.55;

export function auroras(
  second: number,
  calendar: Calendar,
  light: Daylight,
  mapW: number,
  mapH: number,
): Aurora[] {
  const all: Aurora[] = [];
  const year = yearOf(second, calendar);
  OVALS.forEach(({ lat, berths }, o) => {
    const winter = winterAt(year, lat > 0);
    if (winter <= WINTER) return;
    for (let i = 0; i < berths; i++) {
      const pace = LASTS + REST;
      const since = second + dice(i, o, 910) * pace;
      const turn = Math.floor(since / pace);
      const age = since - turn * pace;
      if (age >= LASTS) continue;
      const d = new Dice(i * 4099 + turn, 911 + o);
      const x = ((i + 0.15 + d.next() * 0.7) / berths) * mapW;
      const y = ((90.3 - lat - (d.next() - 0.5) * 7) / 175.5) * mapH;
      const strength =
        Math.min(1, age / GROWS, (LASTS - age) / GROWS) *
        Math.min(1, (winter - WINTER) * 5) *
        (1 - lightAt(light, x / mapW, y / mapH));
      if (strength <= 0.05) continue;
      all.push({
        x,
        y,
        wide: 80 + d.next() * 45,
        folds: d.next() * 100,
        strength,
      });
    }
  });
  return all;
}
