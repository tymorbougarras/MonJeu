/**
 * Where the sun stands over the Earth, for SovNation's day/night cycle.
 * Pure: the renderer asks it each frame and lights the map from the answer.
 *
 * Modes, chosen by the player (DayNightMode):
 * - "cycle": the Earth turns quickly, one day every CYCLE_SECONDS, so the
 *   night visibly sweeps westward across the map during a game. The sun goes
 *   north and south with the game's own year (cycleDeclination).
 * - "real": the sun where it is right now, in real time.
 * - "day": always day (no darkening).
 * - "night": the whole map at night, city lights on.
 */

import { yearAt } from "@sovnation/engine-lib/game/Seasons";

export type DayNightMode = "cycle" | "real" | "day" | "night";

export const DAY_NIGHT_MODES: readonly DayNightMode[] = [
  "cycle",
  "real",
  "day",
  "night",
];

export type SunState =
  | { mode: "off" }
  | { mode: "night" }
  | { mode: "sun"; longitude: number; declination: number };

/** The light on the map now, for what is drawn over the night composite. */
export interface Daylight {
  sun: SunState;
  /** The whole map's light where no sun shines on it. */
  ambient: number;
  /** The light of the darkest night. */
  night: number;
}

/** 1 by day, 0 by night, in the map's own five steps, for a place given as a
 *  share of the map's width and height: composite.frag.glsl's sum. */
export function lightAt(
  { sun, ambient, night }: Daylight,
  across: number,
  down: number,
): number {
  if (sun.mode !== "sun") {
    return Math.min(1, Math.max(0, (ambient - night) / (1 - night)));
  }
  const lon = (across * 2 - 1) * Math.PI - sun.longitude;
  const lat = (0.5 - down) * Math.PI;
  const height =
    Math.sin(lat) * Math.sin(sun.declination) +
    Math.cos(lat) * Math.cos(sun.declination) * Math.cos(lon);
  const day = Math.min(1, Math.max(0, (height + 0.32) / 0.24));
  return Math.floor(day * 5 + 0.5) / 5;
}

/** One full day in "cycle" mode, in seconds. */
export const CYCLE_SECONDS = 8 * 60;

const DEG = Math.PI / 180;
const OBLIQUITY = 23.44 * DEG;

/** Solar declination (radians) for a date, by the usual cosine fit. */
export function solarDeclination(date: Date): number {
  const start = Date.UTC(date.getUTCFullYear(), 0, 0);
  const day = (date.getTime() - start) / 86_400_000;
  return -OBLIQUITY * Math.cos(((2 * Math.PI) / 365) * (day + 10));
}

/**
 * The same for the game's own year. High in the north in June, as it is; in
 * December only a little south of the equator: the far north gets its long
 * winter nights, but most of the land keeps a good light all year round.
 */
export function cycleDeclination(year: number): number {
  const june = Math.cos((year - 0.47) * 2 * Math.PI);
  return (8.44 + 15 * june) * DEG;
}

/** Longitude (radians, -π..π) where the sun is overhead at this instant. */
export function subsolarLongitude(date: Date): number {
  const hours =
    date.getUTCHours() +
    date.getUTCMinutes() / 60 +
    date.getUTCSeconds() / 3600;
  return wrap(-(hours - 12) * 15 * DEG);
}

function wrap(a: number): number {
  return (
    ((((a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI
  );
}

/** The hour it is in Greenwich for as long as the solo test panel holds the
 *  sun still, whatever the player's mode; null when it doesn't. */
let heldHour: number | null = null;

export function holdSun(hour: number | null): void {
  heldHour = hour;
}

/** Its light then shows even on a map drawn without it, to save the PC. */
export function isSunHeld(): boolean {
  return heldHour !== null;
}

/**
 * The sun for a mode. `elapsedSeconds` is the time since the game started
 * (drives "cycle", which begins at local morning over Europe), `year` the
 * time of the game's year when it isn't the one of that second.
 */
export function sunFor(
  mode: DayNightMode,
  now: Date,
  elapsedSeconds: number,
  year = yearAt(elapsedSeconds * 10),
): SunState {
  if (heldHour !== null) {
    return {
      mode: "sun",
      longitude: wrap(-(heldHour - 12) * 15 * DEG),
      declination: SUMMER_DECLINATION,
    };
  }
  switch (mode) {
    case "day":
      return { mode: "off" };
    case "night":
      return { mode: "night" };
    case "real":
      return {
        mode: "sun",
        longitude: subsolarLongitude(now),
        declination: solarDeclination(now),
      };
    case "cycle":
      return {
        mode: "sun",
        // Starts with the sun over the Atlantic and moves west, as it does.
        longitude: wrap(
          -20 * DEG - (2 * Math.PI * elapsedSeconds) / CYCLE_SECONDS,
        ),
        declination: cycleDeclination(year),
      };
  }
}

/**
 * How far the sun must stand (as the cosine of its angle from overhead) for
 * the map to be drawn just as in plain daylight: composite.frag.glsl's `day`
 * reaches 1 at -0.08, and its first dusk band ends a little before.
 */
const FULL_DAY_COS = -0.08;

/**
 * Whether all the map between two corners (0..1 across and down it) is in
 * full daylight. Lighting it then changes nothing, so the renderer skips it.
 */
export function isFullDay(
  sun: SunState,
  left: number,
  top: number,
  right: number,
  bottom: number,
): boolean {
  if (sun.mode !== "sun") return sun.mode === "off";
  const at = (u: number) => u * 2 * Math.PI - Math.PI;
  const x0 = at(Math.max(0, left));
  const x1 = at(Math.min(1, right));
  if (x1 - x0 >= Math.PI) return false;
  // The darkest meridian in view is the one furthest from the sun's.
  const midnight = wrap(sun.longitude + Math.PI);
  const cosHour =
    midnight >= x0 && midnight <= x1
      ? -1
      : Math.min(Math.cos(x0 - sun.longitude), Math.cos(x1 - sun.longitude));
  // Along it the light goes a·sin(lat) + b·cos(lat): one hump and one dip.
  const a = Math.sin(sun.declination);
  const b = Math.cos(sun.declination) * cosHour;
  const south = (0.5 - Math.min(1, bottom)) * Math.PI;
  const north = (0.5 - Math.max(0, top)) * Math.PI;
  const light = (lat: number) => a * Math.sin(lat) + b * Math.cos(lat);
  let least = Math.min(light(south), light(north));
  const dip = wrap(Math.atan2(a, b) + Math.PI);
  if (dip >= south && dip <= north) least = Math.min(least, light(dip));
  return least >= FULL_DAY_COS;
}

/** The sun's declination at the June solstice. */
export const SUMMER_DECLINATION = 23.44 * DEG;

const STORAGE_KEY = "sovnation:day-night";

export function loadDayNightMode(): DayNightMode {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v && (DAY_NIGHT_MODES as readonly string[]).includes(v))
      return v as DayNightMode;
  } catch {
    // Storage unavailable: use the default.
  }
  return "cycle";
}

export function saveDayNightMode(mode: DayNightMode): void {
  try {
    localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    // Not persisted; the choice still applies to this game.
  }
  window.dispatchEvent(new CustomEvent("sov-day-night", { detail: mode }));
}
