import {
  Difficulty,
  GameMapSize,
  GameMapType,
  GameMode,
  GameType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { Config } from "@sovnation/engine-lib/configuration/Config";
import { healthLeft } from "../../../src/client/render/gl/passes/BarPass";

const config = new Config(
  {
    gameMap: GameMapType.World,
    gameMapSize: GameMapSize.Normal,
    difficulty: Difficulty.Medium,
    gameType: GameType.Singleplayer,
    gameMode: GameMode.FFA,
    nations: "default",
    donateGold: false,
    donateTroops: false,
    bots: 0,
    infiniteGold: false,
    infiniteTroops: false,
    instantBuild: false,
    randomSpawn: false,
  },
  false,
);

describe("health bars", () => {
  test.each([UnitType.Warship, UnitType.AircraftCarrier, UnitType.Submarine])(
    "%s: full at its own hull, half at half of it",
    (unitType) => {
      const hull = config.unitInfo(unitType).maxHealth!;
      const left = (health: number) =>
        healthLeft({ unitType, health, veterancy: 0 }, config);
      expect(left(hull)).toBe(1);
      expect(left(hull / 2)).toBe(0.5);
    },
  );

  test("a veteran warship's hull is stronger", () => {
    const health = config.unitInfo(UnitType.Warship).maxHealth!;
    const veteran = { unitType: UnitType.Warship, health, veterancy: 2 };
    expect(healthLeft(veteran, config)).toBeLessThan(1);
  });
});
