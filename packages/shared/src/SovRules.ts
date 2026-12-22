import {
  Difficulty,
  GameMapSize,
  GameMapType,
  GameMode,
  GameType,
} from "@sovnation/engine-api/game/GameTypes";
import { GameConfig } from "@sovnation/engine-api/Schemas";

/**
 * The rules a SovNation game starts with, solo or between friends. The solo
 * page, the lobby page and the server's new private lobbies all take them
 * from here, so everyone in a lobby sees the game the host will start.
 */

/** The map every game opens on. */
export const SOV_DEFAULT_MAP: GameMapType = GameMapType.World4000;

/**
 * A game is won with more than a quarter of the land and a clear lead over
 * the next country (Config.winLeadTenths). With 108 countries on Earth nobody
 * came near the old 60%: every game waited for the finale to end it.
 */
export const SOLO_WIN_THRESHOLD_TENTHS = 250;

/** Minute the finale starts, so a game ends within the hour. */
export const SOLO_FINALE_MINUTE = 50;

/**
 * A player opens the game with the price of a first building, so the first
 * minute holds a choice (a city, a farm, a port, or saving for a resource)
 * instead of two minutes of waiting for the treasury to fill. The nations
 * get it too, but on Easy (EngineConfig.startingGoldFor).
 */
export const SOLO_STARTING_GOLD = 125_000;

/** What a private lobby holds until its host changes something. */
export function privateGameDefaults(): GameConfig {
  return {
    donateGold: false,
    donateTroops: false,
    gameMap: SOV_DEFAULT_MAP,
    gameType: GameType.Private,
    gameMapSize: GameMapSize.Normal,
    difficulty: Difficulty.Medium,
    nations: "default",
    infiniteGold: false,
    infiniteTroops: false,
    maxTimerValue: undefined,
    instantBuild: false,
    randomSpawn: false,
    gameMode: GameMode.FFA,
    // The real countries only: tribes with made-up names took the free land
    // in a minute and filled the leaderboard with strangers.
    bots: 0,
    disabledUnits: [],
    humanStartingGold: SOLO_STARTING_GOLD,
    winThresholdTenths: SOLO_WIN_THRESHOLD_TENTHS,
    overtime: { enabled: true, startMinutes: SOLO_FINALE_MINUTE },
    worldEvents: false,
    seasons: true,
  };
}
