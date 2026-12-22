import { GameType } from "@sovnation/engine-api/game/GameTypes";
import { GameMapType } from "@sovnation/engine-api/game/Maps.gen";
import {
  GROUND_RULES,
  hasPolarClimate,
  latitudeOfRow,
  POLAR_LATITUDE,
  temperateRows,
} from "@sovnation/engine-lib/game/Climate";
import { Ground } from "@sovnation/engine-lib/game/Seasons";
import { lonLatToTile } from "@sovnation/engine-lib/game/WorldEvents";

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
  test("mountains, mud, snow and the ice caps each do their own harm", async () => {
    const { setup } = await import("./util/Setup");
    const { UseRealAttackLogic } = await import("./util/TestConfig");
    const { PlayerType, TerrainType } =
      await import("@sovnation/engine-api/game/GameTypes");
    const game = await setup("plains", {}, [], undefined, UseRealAttackLogic);
    const on = (terrain: number, ground?: Ground) =>
      game.config().attackLogic({
        terrain,
        ground,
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
      });
    const plains = on(TerrainType.Plains);
    const mountain = on(TerrainType.Mountain);
    const mud = on(TerrainType.Plains, Ground.Mud);
    const snow = on(TerrainType.Plains, Ground.Snow);
    const polar = on(TerrainType.Plains, Ground.Polar);
    expect(on(TerrainType.Plains, Ground.Firm)).toEqual(plains);
    expect(mountain.tickFraction).toBeGreaterThan(2.5 * plains.tickFraction);
    expect(mountain.attackerTroopLoss).toBeGreaterThan(
      plains.attackerTroopLoss,
    );
    // Mud slows and kills nobody; snow does both, the ice caps more so.
    expect(mud.tickFraction).toBeGreaterThan(1.5 * plains.tickFraction);
    expect(mud.attackerTroopLoss).toBe(plains.attackerTroopLoss);
    expect(snow.tickFraction).toBeGreaterThan(1.5 * plains.tickFraction);
    expect(snow.attackerTroopLoss).toBeGreaterThan(
      1.3 * plains.attackerTroopLoss,
    );
    expect(polar.tickFraction).toBeGreaterThan(2 * plains.tickFraction);
    expect(polar.attackerTroopLoss).toBeGreaterThan(snow.attackerTroopLoss);
  });

  test("an army feels mud most of all, and never stands still", async () => {
    const { setup } = await import("./util/Setup");
    const { fieldMarchCost, MAX_GROUND_COST } =
      await import("@sovnation/engine-lib/game/Climate");
    const game = await setup("plains");
    const cost = (ground: Ground) =>
      fieldMarchCost(game.map(), game.ref(5, 5), ground);
    expect(cost(Ground.Firm)).toBe(1);
    expect(cost(Ground.Mud)).toBeGreaterThan(cost(Ground.Snow));
    expect(cost(Ground.Snow)).toBeGreaterThan(1.3);
    for (const { march } of Object.values(GROUND_RULES)) {
      expect(march).toBeLessThanOrEqual(MAX_GROUND_COST);
    }
  });

  test("the seasons decide what lies where, the polar circle without them", async () => {
    const { setup } = await import("./util/Setup");
    const at = async (seasons: boolean | undefined, seasonShift?: number) => {
      const game = await setup("plains", {
        gameMap: GameMapType.World4000,
        gameType: GameType.Singleplayer,
        seasons,
        cheats: seasonShift === undefined ? undefined : { seasonShift },
      });
      const map = game.map();
      return (lon: number, lat: number) =>
        game.config().groundAt(map, lonLatToTile(map, lon, lat), 0);
    };
    const plain = await at(false);
    expect(plain(90, 72)).toBe(Ground.Polar);
    expect(plain(90, 60)).toBe(Ground.Firm);
    const spring = await at(undefined);
    expect(spring(90, 60)).toBe(Ground.Firm);
    // The test panel moves the calendar to January.
    const january = await at(true, 13.8 * 600);
    expect(january(90, 60)).toBe(Ground.Snow);
    expect(january(20, 5)).toBe(Ground.Firm);
  });
});
