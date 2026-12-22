import { CustomGameMap, GameType } from "@sovnation/engine-api/game/GameTypes";
import { ClientEnv } from "./ClientEnv";
import { withStory } from "./story/Recorder";
import { getMapName } from "./Utils";
import type { GameView } from "./view/GameView";

/**
 * Whether the running game can be saved and resumed: singleplayer games
 * only. Not the onboarding tutorial: its overlay keeps state a save doesn't
 * carry, so a resumed one could get stuck. Not a scenario's Custom map
 * either: a save doesn't carry its terrain, and after a reload no scenario
 * is loaded to supply it.
 */
export function canBeSaved(game: GameView): boolean {
  const config = game.config().gameConfig();
  return (
    config.gameType === GameType.Singleplayer &&
    config.tutorial !== true &&
    config.gameMap !== CustomGameMap &&
    !game.config().isReplay()
  );
}

export interface GameSave {
  /** Uncompressed. */
  snapshot: Uint8Array;
  meta: { name: string; map: string; tick: number };
}

/** The game as it stands, ready to be kept. */
export async function takeGameSave(game: GameView): Promise<GameSave> {
  const snapshot = withStory(
    game,
    await game.worker.snapshot(ClientEnv.gitCommit()),
  );
  const map = game.config().gameConfig().gameMap;
  return {
    snapshot,
    meta: {
      name: defaultSaveName(getMapName(map) ?? map, new Date()),
      map,
      tick: game.ticks(),
    },
  };
}

/** "World 2026-10-19 14:05": the map and the local time, editable later. */
export function defaultSaveName(mapName: string, at: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const date = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
  const time = `${pad(at.getHours())}:${pad(at.getMinutes())}`;
  // The API caps names at 64 characters.
  return `${mapName.slice(0, 47)} ${date} ${time}`;
}
