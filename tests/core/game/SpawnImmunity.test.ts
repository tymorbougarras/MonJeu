import { PlayerType } from "@sovnation/engine-api/game/GameTypes";
import { GameLike, PlayerLike } from "@sovnation/engine-api/game/ReadViews";
import {
  isSpawnImmune,
  spawnImmunityBlocksAttack,
} from "@sovnation/engine-lib/game/SpawnImmunity";

const player = (type: PlayerType) => ({ type: () => type }) as PlayerLike;
const game = (human: boolean, nation: boolean) =>
  ({
    isSpawnImmunityActive: () => human,
    isNationSpawnImmunityActive: () => nation,
  }) as GameLike;

describe("SpawnImmunity", () => {
  test("humans and nations each follow their own window; bots never", () => {
    const humanOnly = game(true, false);
    expect(isSpawnImmune(player(PlayerType.Human), humanOnly)).toBe(true);
    expect(isSpawnImmune(player(PlayerType.Nation), humanOnly)).toBe(false);
    const nationOnly = game(false, true);
    expect(isSpawnImmune(player(PlayerType.Human), nationOnly)).toBe(false);
    expect(isSpawnImmune(player(PlayerType.Nation), nationOnly)).toBe(true);
    expect(isSpawnImmune(player(PlayerType.Bot), game(true, true))).toBe(false);
  });

  // SovNation: AI nations and tribes respect the start protection too.
  test("every attacker is held back", () => {
    const g = game(true, true);
    const target = player(PlayerType.Human);
    for (const type of [PlayerType.Human, PlayerType.Nation, PlayerType.Bot]) {
      expect(spawnImmunityBlocksAttack(player(type), target, g)).toBe(true);
    }
    expect(
      spawnImmunityBlocksAttack(
        player(PlayerType.Human),
        target,
        game(false, false),
      ),
    ).toBe(false);
  });
});
