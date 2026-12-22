import {
  Difficulty,
  GameMapType,
  GameType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  privateGameDefaults,
  SOLO_FINALE_MINUTE,
  SOLO_STARTING_GOLD,
  SOLO_WIN_THRESHOLD_TENTHS,
} from "@sovnation/shared/SovRules";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GameManager } from "../../src/server/GameManager";
import { mockLogger } from "../util/GameServerHarness";

// Friends used to see OpenFront's lobby (World, 400 tribes, hold 80%) until
// the host touched a setting.
describe("a new private lobby", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("opens on the solo rules when the request brings none", () => {
    const game = new GameManager(mockLogger()).createGame(
      "ABCD1234",
      undefined,
    );
    expect(game?.gameConfig).toEqual(privateGameDefaults());
    expect(game?.gameConfig).toMatchObject({
      gameType: GameType.Private,
      gameMap: GameMapType.World4000,
      difficulty: Difficulty.Medium,
      bots: 0,
      winThresholdTenths: SOLO_WIN_THRESHOLD_TENTHS,
      humanStartingGold: SOLO_STARTING_GOLD,
      overtime: { enabled: true, startMinutes: SOLO_FINALE_MINUTE },
      worldEvents: false,
      seasons: true,
    });
  });

  it("adds none of them to a game that comes with its own", () => {
    const config = new GameManager(mockLogger()).createGame("ABCD1234", {
      gameType: GameType.Public,
    })?.gameConfig;
    expect(config?.winThresholdTenths).toBeUndefined();
    expect(config?.humanStartingGold).toBeUndefined();
  });
});
