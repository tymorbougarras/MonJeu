import { GameMapType } from "@sovnation/engine-api/game/Maps.gen";
import {
  hasPolarClimate,
  latitudeOfRow,
  POLAR_LATITUDE,
  temperateRows,
} from "@sovnation/engine-lib/game/Climate";

describe("climate", () => {
  test("only the Earth map has frozen poles", () => {
    expect(hasPolarClimate(GameMapType.World4000)).toBe(true);
    expect(hasPolarClimate(GameMapType.Europe)).toBe(false);
    expect(hasPolarClimate(undefined)).toBe(false);
  });

  test("the temperate band ends at the polar circles", () => {
    const h = 2060;
    const { from, to } = temperateRows(h);
    expect(latitudeOfRow(from, h)).toBeLessThan(POLAR_LATITUDE);
    expect(latitudeOfRow(from - 1, h)).toBeGreaterThanOrEqual(
      POLAR_LATITUDE - 0.1,
    );
    expect(latitudeOfRow(to - 1, h)).toBeGreaterThan(-POLAR_LATITUDE);
    expect(latitudeOfRow(to, h)).toBeLessThanOrEqual(-POLAR_LATITUDE + 0.1);
  });
});

describe("terrain in combat", () => {
  test("frozen land and mountains are slower and bloodier to take", async () => {
    const { setup } = await import("./util/Setup");
    const { UseRealAttackLogic } = await import("./util/TestConfig");
    const { PlayerType, TerrainType } =
      await import("@sovnation/engine-api/game/GameTypes");
    const game = await setup("plains", {}, [], undefined, UseRealAttackLogic);
    const base = {
      attackTroops: 50_000,
      attacker: { type: PlayerType.Human, numTiles: 1000 },
      defender: {
        type: PlayerType.Human,
        numTiles: 1000,
        troops: 30_000,
        isTraitor: false,
        isDisconnectedTeammate: false,
      },
      defenderHasDefensePost: false,
      falloutRatio: null,
      borderSize: 50,
    };
    const plains = game
      .config()
      .attackLogic({ ...base, terrain: TerrainType.Plains });
    const mountain = game
      .config()
      .attackLogic({ ...base, terrain: TerrainType.Mountain });
    const frozen = game
      .config()
      .attackLogic({ ...base, terrain: TerrainType.Plains, frozen: true });
    expect(mountain.tickFraction).toBeGreaterThan(2.5 * plains.tickFraction);
    expect(mountain.attackerTroopLoss).toBeGreaterThan(
      plains.attackerTroopLoss,
    );
    expect(frozen.tickFraction).toBeGreaterThan(2 * plains.tickFraction);
    expect(frozen.attackerTroopLoss).toBeGreaterThan(plains.attackerTroopLoss);
  });
});
