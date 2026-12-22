import {
  Difficulty,
  GameMapSize,
  GameMapType,
  GameMode,
  GameType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { Config } from "@sovnation/engine-lib/configuration/Config";
import {
  healthLeft,
  wearOf,
} from "../../../../src/client/render/gl/units/Wear";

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

describe("how hurt a ship is", () => {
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

  test("looks worse step by step, and new when it is nearly whole", () => {
    expect([1, 0.95, 0.8, 0.6, 0.59, 0.3, 0.29, 0].map(wearOf)).toEqual([
      0, 0, 1, 1, 2, 2, 3, 3,
    ]);
  });
});
