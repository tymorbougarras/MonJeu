import { PlayerType } from "@sovnation/engine-api/game/GameTypes";
import { GameLike, PlayerLike } from "@sovnation/engine-api/game/ReadViews";

export function isSpawnImmune(player: PlayerLike, game: GameLike): boolean {
  switch (player.type()) {
    case PlayerType.Human:
      return game.isSpawnImmunityActive();
    case PlayerType.Nation:
      return game.isNationSpawnImmunityActive();
    default:
      return false;
  }
}

// SovNation: the start protection holds against everyone, AI nations and
// tribes included (OpenFront: only human attackers respected it).
export function spawnImmunityBlocksAttack(
  _attacker: PlayerLike,
  target: PlayerLike,
  game: GameLike,
): boolean {
  return isSpawnImmune(target, game);
}
