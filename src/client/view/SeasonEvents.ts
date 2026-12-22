import type { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import type { Config } from "@sovnation/engine-lib/configuration/Config";
import {
  isFlooded,
  SEASON_STEP,
  YEAR_TICKS,
  yearTickAt,
} from "@sovnation/engine-lib/game/Seasons";
import {
  type ActiveWorldEvent,
  inWorldEvent,
  WorldEventKind,
} from "@sovnation/engine-lib/game/WorldEvents";
import type { SeaIce } from "./SeaIce";

/**
 * What the season does at a spot, besides snow, mud and the ice of the winter
 * (config.groundAt, SeaIce):
 *
 * - "monsoon", "flood": the bank is under water. No attack on foot takes it
 *   or goes through, only a landing does; marches are slow.
 * - "sandstorm", "forest_fire": no attack on foot takes the land or goes
 *   through; no plane in a sandstorm.
 * - "dry_river": no water left. Armies and attacks cross it on foot, ships
 *   can't move.
 * - "drought": the land around. The farms' harvest of the year is lost, if it
 *   was still growing.
 * - "cold_wave": the water is ice, out of a common winter: as the ice of the
 *   winter, armies cross it, ships are caught, bombs and carriers break it.
 * - "storm", "hurricane": ships lose hull and boats troops, no plane takes off
 *   or lands. A hurricane shuts the ports too.
 *
 * Floods and fires also cost the farms their harvest.
 */
export type SeasonEventKind =
  | "monsoon"
  | "flood"
  | "sandstorm"
  | "forest_fire"
  | "dry_river"
  | "drought"
  | "cold_wave"
  | "storm"
  | "hurricane";

export interface SeasonEvent {
  readonly kind: SeasonEventKind;
  /** Ticks of the game it began and ends at. */
  readonly since: number;
  readonly until: number;
}

const ON_LAND: Partial<Record<WorldEventKind, SeasonEventKind>> = {
  [WorldEventKind.Flood]: "flood",
  [WorldEventKind.Sandstorm]: "sandstorm",
  [WorldEventKind.ForestFire]: "forest_fire",
  [WorldEventKind.Hurricane]: "hurricane",
  [WorldEventKind.SeaStorm]: "storm",
  [WorldEventKind.Drought]: "drought",
};
const ON_WATER: Partial<Record<WorldEventKind, SeasonEventKind>> = {
  [WorldEventKind.Hurricane]: "hurricane",
  [WorldEventKind.SeaStorm]: "storm",
  [WorldEventKind.SeaIce]: "cold_wave",
  [WorldEventKind.Drought]: "dry_river",
};

/** The one that matters most at `tile` now, or null. */
export function seasonEventAt(
  map: GameMap,
  config: Config,
  events: readonly ActiveWorldEvent[],
  sea: SeaIce,
  tick: number,
  tile: TileRef,
): SeasonEvent | null {
  const land = map.isLand(tile);
  const kinds = land ? ON_LAND : ON_WATER;
  let found: SeasonEvent | null = null;
  for (const e of events) {
    const kind = kinds[e.kind];
    if (kind === undefined || !inWorldEvent(map, e, tile, tick)) continue;
    // Of a cold wave and of a drought, the water they really closed.
    if (kind === "cold_wave" && !sea.isSolid(tile)) continue;
    if (kind === "dry_river" && !sea.isDry(tile)) continue;
    if (found !== null && rank(found.kind) <= rank(kind)) continue;
    found = { kind, since: e.startAt, until: e.endAt };
  }
  const season = land ? config.seasonAt(tick) : null;
  if (season === null || !isFlooded(map, tile, season)) return found;
  return { kind: "monsoon", ...monsoonAround(map, config, tick, tile) };
}

/** What closes the way first, then what opens one. */
const RANKS: readonly SeasonEventKind[] = [
  "forest_fire",
  "sandstorm",
  "flood",
  "dry_river",
  "cold_wave",
  "hurricane",
  "storm",
  "drought",
];
const rank = (kind: SeasonEventKind) => RANKS.indexOf(kind);

/** When the rains that cover `tile` at `tick` came, and when they go. */
function monsoonAround(
  map: GameMap,
  config: Config,
  tick: number,
  tile: TileRef,
): { since: number; until: number } {
  const wet = (t: number) => {
    const season = config.seasonAt(t);
    return season !== null && isFlooded(map, tile, season);
  };
  // The water only moves with the steps of the season.
  const gone = yearTickAt(tick, config.seasonShift()) % SEASON_STEP;
  let since = tick - gone;
  let until = since + SEASON_STEP;
  while (until - tick < YEAR_TICKS && wet(until)) until += SEASON_STEP;
  while (since > 0 && tick - since < YEAR_TICKS && wet(since - 1)) {
    since -= SEASON_STEP;
  }
  return { since: Math.max(0, since), until };
}
