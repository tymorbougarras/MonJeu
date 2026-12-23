import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  Difficulty,
  GameMapSize,
  GameMapType,
  GameMode,
  GameType,
  PlayerInfo,
} from "@sovnation/engine-api/game/GameTypes";
import { YEAR_TICKS } from "@sovnation/engine-lib/game/Seasons";
import { genTerrainFromBin } from "@sovnation/engine-lib/game/TerrainMapLoader";
import { lonLatToTile } from "@sovnation/engine-lib/game/WorldEvents";
import { Game } from "@sovnation/engine/game/Game";
import { createGame } from "@sovnation/engine/game/GameImpl";
import {
  restoreGame,
  snapshotGame,
} from "@sovnation/engine/snapshot/GameSnapshot";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { TestConfig } from "./TestConfig";

const EARTH = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../resources/maps/world4000",
);

/** A game whose calendar a test turns by hand, as the test panel does. */
export class CalendarConfig extends TestConfig {
  shift = 0;
  seasonShift(): number {
    return this.shift + super.seasonShift();
  }
}

/** Minutes of a game: what the season is then (Seasons.ts). */
export const SUMMER = 4;
export const AUTUMN = 7;
export const DEEP_WINTER = 13.8;
/** The Amazon in flood, then the rivers of Asia; neither the first year. */
export const AMAZON_RAINS = 18.8;
export const MONSOON = 24.8;

/** Moves the calendar so that the next tick is that minute of a game. */
export function turnTo(game: Game, minute: number): void {
  const config = game.config() as CalendarConfig;
  config.shift =
    (Math.round(minute * 600) - game.ticks() + 10 * YEAR_TICKS) % YEAR_TICKS;
}

/** The real Earth, half size (as a compact game plays it) unless `whole`,
 *  loaded afresh. */
async function loadEarth(whole = false) {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(EARTH, "manifest.json"), "utf8"),
  );
  const load = (part: string) =>
    genTerrainFromBin(
      manifest[part],
      new Uint8Array(fs.readFileSync(path.join(EARTH, `${part}.bin`))),
    );
  return whole
    ? { gameMap: await load("map"), miniGameMap: await load("map4x") }
    : { gameMap: await load("map4x"), miniGameMap: await load("map16x") };
}

/** A game on the real Earth, at that minute's season, one tick old. With
 *  `spawning`, people still choose where to start. */
export async function setupSeasons(
  humans: PlayerInfo[],
  minute = SUMMER,
  difficulty = Difficulty.Medium,
  spawning = false,
  whole = false,
): Promise<Game> {
  console.debug = () => {};
  const { gameMap, miniGameMap } = await loadEarth(whole);
  const config = new CalendarConfig(
    {
      gameMap: GameMapType.World4000,
      gameMapSize: whole ? GameMapSize.Normal : GameMapSize.Compact,
      gameMode: GameMode.FFA,
      gameType: GameType.Singleplayer,
      difficulty,
      nations: "disabled",
      donateGold: false,
      donateTroops: false,
      bots: 0,
      infiniteGold: true,
      infiniteTroops: false,
      instantBuild: true,
      randomSpawn: false,
      worldEvents: false,
      disableNavMesh: false,
    },
    false,
  );
  const game = createGame(humans, [], gameMap, miniGameMap, config);
  if (!spawning) game.endSpawnPhase();
  turnTo(game, minute);
  game.executeNextTick();
  return game;
}

/** The game saved and resumed, at the same day of the year. */
export async function resumed(game: Game, whole = false): Promise<Game> {
  return restoreGame(snapshotGame(game), {
    config: (gc) => {
      const config = new CalendarConfig(gc, false);
      config.shift = (game.config() as CalendarConfig).shift;
      return config;
    },
    ...(await loadEarth(whole)),
  });
}

/** The tile closest to a place that `wanted` accepts. */
export function tileNear(
  game: Game,
  lon: number,
  lat: number,
  wanted: (tile: TileRef) => boolean,
  reach = 40,
): TileRef {
  const center = lonLatToTile(game.map(), lon, lat);
  let best = -1;
  let bestD = Infinity;
  for (let dy = -reach; dy <= reach; dy++) {
    for (let dx = -reach; dx <= reach; dx++) {
      const x = game.x(center) + dx;
      const y = game.y(center) + dy;
      const d = dx * dx + dy * dy;
      if (d >= bestD || !game.isValidCoord(x, y)) continue;
      const tile = game.ref(x, y);
      if (!wanted(tile)) continue;
      best = tile;
      bestD = d;
    }
  }
  if (best < 0) throw new Error(`no such tile near ${lon}, ${lat}`);
  return best;
}
