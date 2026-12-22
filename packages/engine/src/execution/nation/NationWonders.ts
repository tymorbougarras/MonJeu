import { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import { Difficulty } from "@sovnation/engine-api/game/GameTypes";
import {
  WONDER_MAX_COUNTED,
  wonderTiles,
} from "@sovnation/engine-lib/game/Wonders";
import { Game, Player } from "../../game/Game";

/**
 * What a wonder adds to the worth of the country that has it, for a nation
 * that can still use one more. It only settles which war comes first among
 * those worth fighting anyway: 2 % of gold is no reason to start one. Easy
 * nations just enjoy those on their land.
 */
const WONDER_PULL: Record<Difficulty, number> = {
  [Difficulty.Easy]: 0,
  [Difficulty.Medium]: 0.1,
  [Difficulty.Hard]: 0.2,
  [Difficulty.Impossible]: 0.3,
};

/** They never move: found once a game. */
const spots = new WeakMap<GameMap, readonly TileRef[]>();

function wonderSpots(map: GameMap): readonly TileRef[] {
  let tiles = spots.get(map);
  if (tiles === undefined) {
    tiles = wonderTiles(map).filter((t): t is TileRef => t !== null);
    spots.set(map, tiles);
  }
  return tiles;
}

/** How much more `target` is worth to `player` for its wonders: 1 for none. */
export function wonderPull(game: Game, player: Player, target: Player): number {
  const config = game.config();
  const pull = WONDER_PULL[config.gameConfig().difficulty];
  if (pull === 0 || !config.wonders()) return 1;
  let ours = 0;
  let theirs = 0;
  for (const tile of wonderSpots(game.map())) {
    const owner = game.ownerID(tile);
    if (owner === player.smallID()) ours++;
    else if (owner === target.smallID()) theirs++;
  }
  const more = Math.min(theirs, Math.max(0, WONDER_MAX_COUNTED - ours));
  return 1 + pull * more;
}
