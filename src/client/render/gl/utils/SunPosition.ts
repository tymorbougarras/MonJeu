/**
 * Where the sun stands over the Earth, for SovNation's day/night cycle.
 * Pure: the renderer asks it each frame and lights the map from the answer.
 *
 * Modes, chosen by the player (DayNightMode):
 * - "cycle": the real geometry (declination of today's date) but the Earth
 *   turns quickly, one day every CYCLE_SECONDS, so the night visibly sweeps
 *   westward across the map during a game.
 * - "real": the sun where it is right now, in real time.
 * - "day": always day (no darkening).
 * - "night": the whole map at night, city lights on.
 */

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

/**
 * The sun for a mode. `elapsedSeconds` is the time since the game started
 * (drives "cycle", which begins at local morning over Europe).
 */
export function sunFor(
  mode: DayNightMode,
  now: Date,
  elapsedSeconds: number,
): SunState {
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
        // Always northern summer: long days over most of the land.
        declination: SUMMER_DECLINATION,
      };
  }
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
