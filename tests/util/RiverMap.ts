import { GameMap } from "@sovnation/engine-api/game/GameMap";
import {
  Difficulty,
  GameMapSize,
  GameMapType,
  GameMode,
  GameType,
  PlayerInfo,
} from "@sovnation/engine-api/game/GameTypes";
import { GameConfig } from "@sovnation/engine-api/Schemas";
import { genTerrainFromBin } from "@sovnation/engine-lib/game/TerrainMapLoader";
import { EngineConfig } from "@sovnation/engine/configuration/EngineConfig";
import { Game } from "@sovnation/engine/game/Game";
import { createGame } from "@sovnation/engine/game/GameImpl";

const LAND = 0x80;
const SHORE = 0x40;
const OCEAN = 0x20;

/** A map of plains with water wherever `isWater` says so. */
async function terrain(
  width: number,
  height: number,
  isWater: (x: number, y: number) => boolean,
): Promise<GameMap> {
  const bytes = new Uint8Array(width * height);
  let land = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const water = isWater(x, y);
      let shore = false;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        if (isWater(nx, ny) !== water) shore = true;
      }
      if (!water) land++;
      bytes[y * width + x] =
        (water ? OCEAN | 1 : LAND | 1) | (shore ? SHORE : 0);
    }
  }
  return genTerrainFromBin({ width, height, num_land_tiles: land }, bytes);
}

export interface River {
  /** Tiles of water between the two plains. */
  river: number;
  width?: number;
  height?: number;
  /** The first column of water. */
  at?: number;
}

/**
 * Two plains on both sides of a river that runs from the top of the map to
 * its bottom. Fresh maps: a game changes them.
 */
export async function riverMaps({
  river,
  width = 208,
  height = 96,
  at = 100,
}: River): Promise<{ gameMap: GameMap; miniGameMap: GameMap }> {
  const isWater = (x: number) => x >= at && x < at + river;
  return {
    gameMap: await terrain(width, height, isWater),
    // A river narrower than a mini-map tile still flows on it.
    miniGameMap: await terrain(
      width >> 1,
      height >> 1,
      (x) => isWater(x * 2) || isWater(x * 2 + 1),
    ),
  };
}

interface GameOptions {
  config?: Partial<GameConfig>;
  ConfigClass?: typeof EngineConfig;
}

/** A game on riverMaps, past its spawn phase. */
export async function riverGame(
  river: River,
  players: PlayerInfo[],
  options: GameOptions = {},
): Promise<Game> {
  return playOn(await riverMaps(river), players, options);
}

/** A game on a map of plains with water wherever `isWater` says so. */
export async function drawnGame(
  width: number,
  height: number,
  isWater: (x: number, y: number) => boolean,
  players: PlayerInfo[],
  options: GameOptions = {},
): Promise<Game> {
  const maps = {
    gameMap: await terrain(width, height, isWater),
    // As in the game's maps: water as soon as one of its four tiles is.
    miniGameMap: await terrain(width >> 1, height >> 1, (x, y) =>
      [0, 1, 2, 3].some((i) => isWater(x * 2 + (i & 1), y * 2 + (i >> 1))),
    ),
  };
  return playOn(maps, players, options);
}

function playOn(
  { gameMap, miniGameMap }: { gameMap: GameMap; miniGameMap: GameMap },
  players: PlayerInfo[],
  options: GameOptions,
): Game {
  console.debug = () => {};
  const Config = options.ConfigClass ?? EngineConfig;
  const game = createGame(
    players,
    [],
    gameMap,
    miniGameMap,
    new Config(
      {
        gameMap: GameMapType.Asia,
        gameMapSize: GameMapSize.Normal,
        gameMode: GameMode.FFA,
        gameType: GameType.Singleplayer,
        difficulty: Difficulty.Medium,
        nations: "disabled",
        donateGold: false,
        donateTroops: false,
        bots: 0,
        infiniteGold: false,
        infiniteTroops: false,
        instantBuild: false,
        randomSpawn: false,
        ...options.config,
      },
      false,
    ),
  );
  game.endSpawnPhase();
  return game;
}
