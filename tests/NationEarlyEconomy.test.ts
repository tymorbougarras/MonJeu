import {
  Difficulty,
  GameMode,
  MAX_UPGRADE_AMOUNT,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { Config } from "@sovnation/engine-lib/configuration/Config";
import { HYDROGEN_BLAST } from "@sovnation/engine-lib/game/Balance";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { ConstructionExecution } from "@sovnation/engine/execution/ConstructionExecution";
import { NationStructureBehavior } from "@sovnation/engine/execution/nation/NationStructureBehavior";
import { UpgradeStructureExecution } from "@sovnation/engine/execution/UpgradeStructureExecution";
import type { Game } from "@sovnation/engine/game/Game";
import { createGame, L, W } from "./core/pathfinding/_fixtures";
import { TestConfig } from "./util/TestConfig";

// size x size with a lake in the middle half: `nation` owns the west coast, `other` the
// east coast, optionally with team spawn areas on either shore. When landlocked, `coast`
// owns the west shore and `nation` only the land behind it.
function setupCoast(
  config: {
    difficulty: Difficulty;
    gameMode?: GameMode;
    disabledUnits?: UnitType[];
    startingGold?: number;
  },
  { spawnAreas = false, landlocked = false, size = 100 } = {},
) {
  const westEnd = size / 4;
  const grid: string[] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      grid.push(x < westEnd || x >= size - westEnd ? L : W);
    }
  }
  const team = config.gameMode === GameMode.Team;
  const game = createGame(
    { width: size, height: size, grid },
    team ? { ...config, playerTeams: 2 } : config,
    spawnAreas
      ? {
          "2": [
            { x: 0, y: 0, width: size / 2, height: size },
            { x: size / 2, y: 0, width: size / 2, height: size },
          ],
        }
      : undefined,
  );
  const add = (id: string) =>
    game.addPlayer(new PlayerInfo(id, PlayerType.Nation, null, `${id}_id`));
  const nation = add("nation");
  const coast = add("coast");
  const other = add("other");
  game.map().forEachTile((tile) => {
    if (!game.map().isLand(tile)) return;
    const x = game.x(tile);
    if (x >= westEnd) other.conquer(tile);
    else if (landlocked && x >= 10) coast.conquer(tile);
    else nation.conquer(tile);
  });
  const cities = (n: number) => {
    for (let i = 0; i < n; i++) {
      nation.buildUnit(UnitType.City, game.ref(5, 10 + 20 * i), {});
    }
  };
  const behavior = new NationStructureBehavior(
    new PseudoRandom(7),
    game,
    nation,
  );
  const spy = vi.spyOn(game, "addExecution");
  const built = () =>
    spy.mock.calls
      .map((c) => c[0])
      .filter((e) => e instanceof ConstructionExecution)
      .map((e) => e["constructionType"]);
  const upgraded = () =>
    spy.mock.calls
      .map((c) => c[0])
      .filter((e) => e instanceof UpgradeStructureExecution)
      .map((e) => e["unitId"]);
  const builtTiles = (): number[] =>
    spy.mock.calls
      .map((c) => c[0])
      .filter((e) => e instanceof ConstructionExecution)
      .map((e) => e["tile"]);
  // Lifetime income, which tells Hard & Impossible whether a save-up target is within reach
  const earned = (gold: bigint) => {
    nation.addGold(gold);
    nation.removeGold(gold);
  };
  return {
    game,
    nation,
    coast,
    behavior,
    cities,
    built,
    builtTiles,
    upgraded,
    earned,
  };
}

describe("Nation economy at the start", () => {
  const team = GameMode.Team;
  const ffa = GameMode.FFA;

  it.each([Difficulty.Medium, Difficulty.Hard, Difficulty.Impossible])(
    "%s builds a port before its first city when teams spawn apart",
    (difficulty) => {
      const { nation, behavior, built } = setupCoast(
        { difficulty, gameMode: team },
        { spawnAreas: true },
      );
      nation.addGold(200_000n);
      behavior.handleStructures();
      expect(built()).toEqual([UnitType.Port]);
    },
  );

  it("a landlocked nation builds a factory first there", () => {
    const { nation, behavior, built } = setupCoast(
      { difficulty: Difficulty.Hard, gameMode: team },
      { spawnAreas: true, landlocked: true },
    );
    nation.addGold(200_000n);
    behavior.handleStructures();
    expect(built()).toEqual([UnitType.Factory]);
  });

  it.each([
    ["Easy", Difficulty.Easy, team, true],
    ["without team spawn areas", Difficulty.Hard, team, false],
    ["FFA", Difficulty.Hard, ffa, false],
  ])("%s: builds a city first", (_, difficulty, gameMode, spawnAreas) => {
    const { nation, behavior, built } = setupCoast(
      { difficulty, gameMode },
      { spawnAreas },
    );
    nation.addGold(200_000n);
    behavior.handleStructures();
    expect(built()).toEqual([UnitType.City]);
  });

  // The second city costs 250k, and feels like 500k while saving up for nukes. In team
  // games one port per city is due, so the first port (125k) comes first. Easy, with
  // no income yet, does not save for nukes out of reach (SovNation's cost 38M).
  it.each([
    [Difficulty.Hard, ffa, [UnitType.City]],
    [Difficulty.Hard, team, [UnitType.Port]],
    [Difficulty.Easy, ffa, [UnitType.City]],
  ])(
    "%s %s: with one city and 300k gold builds %j",
    (difficulty, gameMode, expected) => {
      const { nation, behavior, cities, built } = setupCoast({
        difficulty,
        gameMode,
      });
      cities(1);
      nation.addGold(300_000n);
      behavior.handleStructures();
      expect(built()).toEqual(expected);
    },
  );

  // Without a coast, the first factory (125k) comes right after the first city
  it.each([
    [Difficulty.Medium, ffa, 300_000n, [UnitType.Factory]],
    [Difficulty.Impossible, team, 300_000n, [UnitType.Factory]],
    [Difficulty.Hard, ffa, 100_000n, []],
    [Difficulty.Easy, ffa, 300_000n, []],
  ])(
    "%s %s, landlocked: with one city and %i gold builds %j",
    (difficulty, gameMode, gold, expected) => {
      const { nation, behavior, cities, built } = setupCoast(
        { difficulty, gameMode },
        { landlocked: true },
      );
      cities(1);
      nation.addGold(gold);
      behavior.handleStructures();
      expect(built()).toEqual(expected);
    },
  );

  it("keeps the build order: with two cities the port comes before the third city", () => {
    const { nation, behavior, cities, built } = setupCoast({
      difficulty: Difficulty.Hard,
      gameMode: ffa,
    });
    cities(2);
    nation.addGold(1_000_000n);
    behavior.handleStructures();
    expect(built()).toEqual([UnitType.Port]);
  });

  // One port per city in team games (teammates are safe trade partners), 0.75 otherwise
  it.each([
    [Difficulty.Hard, team, true],
    [Difficulty.Hard, ffa, false],
    [Difficulty.Easy, team, false],
  ])(
    "%s %s: with four cities and three ports wants another port: %s",
    (difficulty, gameMode, expected) => {
      const { game, nation, behavior, cities } = setupCoast({
        difficulty,
        gameMode,
      });
      cities(4);
      for (const y of [10, 40, 70]) {
        nation.buildUnit(UnitType.Port, game.ref(24, y), {});
      }
      expect(behavior["shouldBuildStructure"](UnitType.Port, 4, true)).toBe(
        expected,
      );
    },
  );

  it.each([
    [Difficulty.Easy, 5],
    [Difficulty.Medium, 3],
    [Difficulty.Hard, 3],
    [Difficulty.Impossible, 3],
  ])(
    "%s on a coast wants its first factory with %i cities",
    (difficulty, n) => {
      const { behavior } = setupCoast({ difficulty, gameMode: ffa });
      const due = (cities: number) =>
        behavior["levelsDue"](UnitType.Factory, cities, true);
      expect(due(n - 1)).toBe(0);
      expect(due(n)).toBe(1);
    },
  );

  // Real city costs: 500k for the third, 1M for the fourth, then 500k more each (SovNation).
  // Harder nations start saving later and inflate cities less while they do.
  it.each([
    [Difficulty.Medium, 2, 500_000n],
    [Difficulty.Medium, 4, 6_300_000n],
    [Difficulty.Hard, 3, 1_000_000n],
    [Difficulty.Hard, 4, 5_100_000n],
    [Difficulty.Impossible, 4, 1_500_000n],
    [Difficulty.Impossible, 5, 6_000_000n],
  ])(
    "%s: with %i cities the next one feels like %i",
    (difficulty, owned, perceived) => {
      const { behavior, cities, earned } = setupCoast({
        difficulty,
        gameMode: ffa,
      });
      cities(owned);
      earned(10_000_000n);
      expect(behavior["getPerceivedCost"](UnitType.City)).toBe(perceived);
    },
  );

  // SovNation: nukes wait for the endgame (minute 30): long before it, nobody saves for
  // them, and the next city feels like its price (the fifth city costs 1.5M)
  it.each([Difficulty.Medium, Difficulty.Hard, Difficulty.Impossible])(
    "%s: no saving for nukes far from the endgame",
    (difficulty) => {
      const { game, behavior, cities, earned } = setupCoast({
        difficulty,
        gameMode: ffa,
      });
      (game.config() as TestConfig).setEndgameMinute(30);
      cities(4);
      earned(10_000_000n);
      expect(behavior["getPerceivedCost"](UnitType.City)).toBe(1_500_000n);
    },
  );

  // A missile silo and an atom bomb cost 3M: Medium saves for them within 12 minutes of income, Hard
  // within 7.5, Impossible within 9 (half as long again as for the bombs that follow), and income
  // earned so far counts twice as the current rate
  it.each([
    [Difficulty.Medium, 4, 0n, 1_500_000n],
    [Difficulty.Medium, 4, 120_000n, 1_500_000n],
    [Difficulty.Medium, 4, 130_000n, 6_300_000n],
    [Difficulty.Hard, 4, 190_000n, 1_500_000n],
    [Difficulty.Hard, 4, 200_000n, 5_100_000n],
    [Difficulty.Impossible, 5, 160_000n, 2_000_000n],
    [Difficulty.Impossible, 5, 170_000n, 6_000_000n],
  ])(
    "%s: with %i cities and %i gold earned in the first minute, the next city feels like %i",
    (difficulty, owned, income, perceived) => {
      const { behavior, cities, earned } = setupCoast({
        difficulty,
        gameMode: ffa,
      });
      cities(owned);
      earned(income);
      expect(behavior["getPerceivedCost"](UnitType.City)).toBe(perceived);
    },
  );

  // An atom bomb costs 1M, a hydrogen bomb 5M, a MIRV 15M, a first missile silo 2M
  it.each([
    [0n, false, 25_000_000n],
    [100_000n, true, 1_000_000n],
    [100_000n, false, 25_000_000n],
    [300_000n, false, 3_000_000n],
    [300_000n, true, 3_000_000n],
    [600_000n, true, 5_000_000n],
    [1_900_000n, true, 15_000_000n],
    [2_200_000n, true, 20_000_000n],
    [3_600_000n, true, 25_000_000n],
  ])(
    "saves up for what an income of 2x%i a minute pays for (silo: %s): %i",
    (income, silo, target) => {
      const { game, nation, behavior, cities, earned } = setupCoast({
        difficulty: Difficulty.Hard,
        gameMode: ffa,
      });
      cities(4);
      if (silo) nation.buildUnit(UnitType.MissileSilo, game.ref(15, 50), {});
      behavior["mirvPlan"] = () => ({ worth: true, patience: 1 });
      earned(income);
      expect(behavior["getSaveUpTarget"]()).toBe(target);
    },
  );

  // Cities disabled: about one city per 2000 tiles. The second port costs 250k, 400k while saving
  it.each([
    [100, 2_500, 250_000n],
    [200, 10_000, 400_000n],
  ])(
    "without cities, on a %i-wide map (%i tiles) the second port feels like %i",
    (size, tiles, perceived) => {
      const { game, nation, behavior, earned } = setupCoast(
        {
          difficulty: Difficulty.Hard,
          gameMode: ffa,
          disabledUnits: [UnitType.City],
        },
        { size },
      );
      earned(10_000_000n);
      expect(nation.numTilesOwned()).toBe(tiles);
      nation.buildUnit(UnitType.Port, game.ref(size / 4 - 1, 10), {});
      expect(behavior["getPerceivedCost"](UnitType.Port)).toBe(perceived);
    },
  );
});

// 200x200, so these few structures stay below the density at which nations upgrade anyway
describe("Nation structure upgrades", () => {
  const ffa = GameMode.FFA;

  // A SAM at (10, 20) with the test config's range of 20, a city it covers, and `other`
  function withSam(difficulty: Difficulty, other: [UnitType, number, number]) {
    const setup = setupCoast({ difficulty, gameMode: ffa }, { size: 200 });
    const { game, nation } = setup;
    const sam = nation.buildUnit(UnitType.SAMLauncher, game.ref(10, 20), {});
    nation.buildUnit(UnitType.City, game.ref(10, 30), {});
    nation.buildUnit(other[0], game.ref(other[1], other[2]), {});
    nation.addGold(10_000_000n);
    return { ...setup, sam };
  }

  it.each([Difficulty.Hard, Difficulty.Impossible])(
    "%s upgrades its SAM instead of building one when it already covers every structure",
    (difficulty) => {
      const { behavior, sam, built, upgraded } = withSam(difficulty, [
        UnitType.Factory,
        20,
        25,
      ]);
      expect(behavior["maybeSpawnStructure"](UnitType.SAMLauncher)).toBe(true);
      expect(upgraded()).toEqual([sam.id()]);
      expect(built()).toEqual([]);
    },
  );

  it.each([
    ["a city is out of SAM range", Difficulty.Hard, UnitType.City, 10, 190],
    ["a port is out of SAM range", Difficulty.Hard, UnitType.Port, 49, 25],
    ["an airport is out of it", Difficulty.Hard, UnitType.Airport, 10, 190],
    ["a gold mine is out of it", Difficulty.Hard, UnitType.GoldMine, 10, 190],
    ["Easy", Difficulty.Easy, UnitType.Factory, 20, 25],
  ])("builds another SAM when %s", (_, difficulty, type, x, y) => {
    const { behavior, built, upgraded } = withSam(difficulty, [type, x, y]);
    expect(behavior["maybeSpawnStructure"](UnitType.SAMLauncher)).toBe(true);
    expect(built()).toEqual([UnitType.SAMLauncher]);
    expect(upgraded()).toEqual([]);
  });

  it.each([Difficulty.Hard, Difficulty.Impossible])(
    "%s builds another SAM when a city is out of SAM range, however dense its structures",
    (difficulty) => {
      const { game, nation, behavior, built, upgraded } = withSam(difficulty, [
        UnitType.City,
        10,
        190,
      ]);
      nation.addGold(20_000_000n);
      // Six more factories the SAM covers
      for (const x of [20, 25]) {
        for (const y of [22, 26, 30]) {
          nation.buildUnit(UnitType.Factory, game.ref(x, y), {});
        }
      }
      expect(behavior["getTotalStructureDensity"]()).toBeGreaterThan(1 / 1500);
      expect(behavior["maybeSpawnStructure"](UnitType.SAMLauncher)).toBe(true);
      expect(built()).toEqual([UnitType.SAMLauncher]);
      expect(upgraded()).toEqual([]);
    },
  );

  it.each([Difficulty.Easy, Difficulty.Medium, Difficulty.Hard])(
    "%s upgrades its SAM once its land gives it the right to no other, whatever is uncovered",
    (difficulty) => {
      const { nation, behavior, sam, built, upgraded } = withSam(difficulty, [
        UnitType.City,
        10,
        190,
      ]);
      vi.spyOn(nation, "samsLeft").mockReturnValue(0);
      expect(behavior["maybeSpawnStructure"](UnitType.SAMLauncher)).toBe(true);
      expect(upgraded()).toEqual([sam.id()]);
      expect(built()).toEqual([]);
    },
  );

  const within20 = (game: Game, a: number, b: number) =>
    game.euclideanDistSquared(a, b) <= 20 ** 2;

  it("Hard values a SAM spot by the structure no SAM covers over one by its biggest, covered city", () => {
    const { game, nation, behavior } = withSam(Difficulty.Hard, [
      UnitType.Factory,
      30,
      150,
    ]);
    const [city] = nation.units(UnitType.City);
    for (let i = 1; i < 50; i++) city.increaseLevel();
    const value = behavior["placement"]["samLauncherValue"](false);
    // 15 tiles from the factory vs 15 tiles from the city
    expect(value(game.ref(30, 135))).toBeGreaterThan(value(game.ref(10, 45)));
  });

  it.each([
    [Difficulty.Medium, UnitType.Airport],
    [Difficulty.Medium, UnitType.OilWell],
    [Difficulty.Impossible, UnitType.Airport],
    [Difficulty.Impossible, UnitType.OilWell],
  ])("%s wants a SAM near its %s", (difficulty, type) => {
    const { game, behavior } = withSam(difficulty, [type, 30, 150]);
    const value = behavior["placement"]["samLauncherValue"](false);
    // 15 tiles from it, and 40 tiles from it, as far from the border
    expect(value(game.ref(30, 135))).toBeGreaterThan(value(game.ref(30, 110)));
  });

  it("Impossible with plenty of spare gold puts a new SAM over land no SAM covers", () => {
    const { game, nation, behavior, sam, built, builtTiles } = withSam(
      Difficulty.Impossible,
      [UnitType.Factory, 20, 25],
    );
    nation.addGold(90_000_000n);
    expect(behavior["maybeSpawnStructure"](UnitType.SAMLauncher)).toBe(true);
    expect(built()).toEqual([UnitType.SAMLauncher]);
    expect(within20(game, builtTiles()[0], sam.tile())).toBe(false);
  });

  // A SAM guarding a level-10 city and a level-3 SAM guarding a level-100 city, on land that gives
  // the right to three. 29M beyond the 25M savings pays for one more level, the sixth (17M) or the
  // seventh (20M). From level 3 a SAM outranges the hydrogen bomb.
  it.each([
    ["first raises a SAM the hydrogen bomb outranges to level 3", 2, 3, 3],
    ["then the one guarding the most", 3, 3, 4],
  ])("Impossible %s", (_, smallLevel, smallAfter, bigAfter) => {
    const { game, nation, behavior } = setupCoast(
      { difficulty: Difficulty.Impossible, gameMode: ffa },
      { size: 200 },
    );
    const guarded = (y: number, samLevel: number, cityLevel: number) => {
      const sam = nation.buildUnit(UnitType.SAMLauncher, game.ref(10, y), {});
      for (let i = 1; i < samLevel; i++) sam.increaseLevel();
      const city = nation.buildUnit(UnitType.City, game.ref(10, y + 10), {});
      for (let i = 1; i < cityLevel; i++) city.increaseLevel();
      return sam;
    };
    const config = game.config();
    vi.spyOn(config, "samRange").mockImplementation((level) => 15 + 2 * level);
    vi.spyOn(config, "nukeMagnitudes").mockReturnValue({ inner: 9, outer: 20 });
    const small = guarded(20, smallLevel, 10);
    const big = guarded(120, 3, 100);
    nation.addGold(54_000_000n);
    game.endSpawnPhase();
    expect(behavior["maybeSpawnStructure"](UnitType.SAMLauncher)).toBe(true);
    game.executeNextTick();
    expect(small.level()).toBe(smallAfter);
    expect(big.level()).toBe(bigAfter);
  });

  it("a level-2 SAM outranges the hydrogen bomb of today", () => {
    const { game, behavior } = setupCoast({
      difficulty: Difficulty.Hard,
      gameMode: ffa,
    });
    const config = game.config();
    vi.spyOn(config, "samRange").mockImplementation((level) =>
      Config.prototype.samRange.call(config, level),
    );
    vi.spyOn(config, "nukeMagnitudes").mockReturnValue(HYDROGEN_BLAST);
    expect(behavior["hydroProofSamLevel"]()).toBe(2);
  });

  // Ports are due (cities disabled: one city per 2000 tiles), and nothing else is. Without silos
  // the nation saves up for a SAM (1M).
  function withPort(
    difficulty: Difficulty,
    { shortCoast, gold = 5_000_000n }: { shortCoast: boolean; gold?: bigint },
  ) {
    const setup = setupCoast(
      {
        difficulty,
        gameMode: ffa,
        // Farms and airports are SovNation's, tested in their own files.
        disabledUnits: [
          UnitType.City,
          UnitType.Factory,
          UnitType.MissileSilo,
          UnitType.Farm,
          UnitType.Airport,
        ],
      },
      { size: 200 },
    );
    const { game, nation, coast } = setup;
    if (shortCoast) {
      // Leave the nation 10 tiles of shore, all too close to its port for another one
      game.map().forEachTile((tile) => {
        if (
          game.owner(tile) === nation &&
          game.x(tile) >= 45 &&
          game.y(tile) >= 10
        ) {
          coast.conquer(tile);
        }
      });
    }
    const port = nation.buildUnit(UnitType.Port, game.ref(49, 5), {});
    nation.addGold(gold);
    return { ...setup, port };
  }

  it.each([Difficulty.Medium, Difficulty.Hard, Difficulty.Impossible])(
    "%s upgrades its port when the coast has no room for another",
    (difficulty) => {
      const { behavior, port, built, upgraded } = withPort(difficulty, {
        shortCoast: true,
      });
      expect(behavior.handleStructures()).toBe(true);
      expect(upgraded()).toEqual([port.id()]);
      expect(built()).toEqual([]);
    },
  );

  // The next port levels cost 250k, 500k, then 1M each. With four city equivalents the nation
  // wants three ports, so two more levels.
  it.each([
    ["what the gold beyond the 1M savings pays for", 1_500_000n, 1],
    ["what the port ratio asks for", 1_000_000_000n, 2],
  ])("upgrades its port by %s", (_, gold, levels) => {
    const { game, behavior, port } = withPort(Difficulty.Hard, {
      shortCoast: true,
      gold,
    });
    expect(behavior.handleStructures()).toBe(true);
    game.endSpawnPhase();
    game.executeNextTick();
    expect(port.level()).toBe(1 + levels);
  });

  // Two cities and a port leave nothing else due, and are dense enough to upgrade a city.
  // The nation saves up 30M for five hydrogen bombs.
  function withCities(difficulty: Difficulty) {
    const setup = setupCoast({
      difficulty,
      gameMode: ffa,
      disabledUnits: [UnitType.Farm, UnitType.Airport],
    });
    const { game, nation, cities } = setup;
    cities(2);
    nation.buildUnit(UnitType.Port, game.ref(24, 50), {});
    // SovNation prices keep climbing past 1M, so 50 city levels cost ~640M.
    nation.addGold(5_000_000_000n);
    expect(setup.behavior.handleStructures()).toBe(true);
    game.endSpawnPhase();
    game.executeNextTick();
    const cityLevels = nation
      .units(UnitType.City)
      .reduce((sum, c) => sum + c.level(), 0);
    return { ...setup, cityLevels };
  }

  it.each([
    [Difficulty.Easy, 3],
    [Difficulty.Medium, 10],
    [Difficulty.Hard, MAX_UPGRADE_AMOUNT],
    [Difficulty.Impossible, MAX_UPGRADE_AMOUNT],
  ])("%s buys at most %i city levels at once", (difficulty, levels) => {
    expect(withCities(difficulty).cityLevels).toBe(2 + levels);
  });

  it.each([Difficulty.Hard, Difficulty.Impossible])(
    "%s spends the gold left after a full city upgrade on other structures",
    (difficulty) => {
      const { game, nation, behavior } = withCities(difficulty);
      expect(nation.gold()).toBeGreaterThan(900_000_000n);
      expect(behavior.handleStructures()).toBe(true);
      game.executeNextTick();
      // 52 city levels ask for 39 ports in FFA
      const [port] = nation.units(UnitType.Port);
      expect(port.level()).toBe(39);
    },
  );

  it("Easy does not", () => {
    const { behavior, built, upgraded } = withPort(Difficulty.Easy, {
      shortCoast: true,
    });
    expect(behavior.handleStructures()).toBe(false);
    expect(upgraded()).toEqual([]);
    expect(built()).toEqual([]);
  });

  it("builds a new port while the coast has room", () => {
    const { behavior, built, upgraded } = withPort(Difficulty.Hard, {
      shortCoast: false,
    });
    expect(behavior.handleStructures()).toBe(true);
    expect(built()).toEqual([UnitType.Port]);
    expect(upgraded()).toEqual([]);
  });
});

describe("Nation upgrades without SAM cover", () => {
  // A SAM still under construction at (10, 20) covers a city at (10, 30); nothing covers the
  // one at (10, size - 10). Both cities are at level 4.
  function cappedCities(
    difficulty: Difficulty,
    enemySilo: boolean,
    samsDisabled = false,
    size = 100,
  ) {
    const setup = setupCoast(
      {
        difficulty,
        gameMode: GameMode.FFA,
        disabledUnits: samsDisabled ? [UnitType.SAMLauncher] : [],
      },
      { size },
    );
    const { game, nation } = setup;
    if (!samsDisabled) {
      const sam = nation.buildUnit(UnitType.SAMLauncher, game.ref(10, 20), {});
      sam.setUnderConstruction(true);
    }
    for (const y of [30, size - 10]) {
      const city = nation.buildUnit(UnitType.City, game.ref(10, y), {});
      for (let l = 1; l < 4; l++) city.increaseLevel();
    }
    if (enemySilo) {
      game
        .player("other_id")
        .buildUnit(UnitType.MissileSilo, game.ref(size - 20, 50), {});
    }
    nation.addGold(10_000_000n);
    return setup;
  }

  it.each([
    [Difficulty.Impossible, true, false, [UnitType.SAMLauncher], 0],
    [Difficulty.Impossible, false, false, [], 1],
    [Difficulty.Hard, true, false, [], 1],
    [Difficulty.Impossible, true, true, [], 1],
  ])(
    "%s, enemy owns a silo: %s, SAMs disabled: %s, builds %j and upgrades %i cities",
    (difficulty, enemySilo, samsDisabled, built, upgrades) => {
      const setup = cappedCities(difficulty, enemySilo, samsDisabled);
      expect(setup.behavior["maybeSpawnStructure"](UnitType.City)).toBe(true);
      expect(setup.built()).toEqual(built);
      expect(setup.upgraded()).toHaveLength(upgrades);
    },
  );

  it("goes on without a SAM once its land gives it the right to no other", () => {
    const setup = cappedCities(Difficulty.Impossible, true);
    vi.spyOn(setup.nation, "samsLeft").mockReturnValue(0);
    expect(setup.behavior["maybeSpawnStructure"](UnitType.City)).toBe(true);
    expect(setup.built()).toEqual([]);
    expect(setup.upgraded()).toHaveLength(1);
  });

  it("puts that SAM over the city nothing covers", () => {
    const { game, behavior, builtTiles } = cappedCities(
      Difficulty.Impossible,
      true,
    );
    behavior["maybeSpawnStructure"](UnitType.City);
    expect(
      game.euclideanDistSquared(builtTiles()[0], game.ref(10, 90)),
    ).toBeLessThanOrEqual(20 ** 2);
  });

  it("finds a spot for that SAM in a corner of a large territory", () => {
    const { game, nation, builtTiles } = cappedCities(
      Difficulty.Impossible,
      true,
      false,
      400,
    );
    for (let seed = 0; seed < 10; seed++) {
      const behavior = new NationStructureBehavior(
        new PseudoRandom(seed),
        game,
        nation,
      );
      expect(behavior["buildCoveringSam"]()).toBe(true);
    }
    for (const tile of builtTiles()) {
      expect(
        game.euclideanDistSquared(tile, game.ref(10, 390)),
      ).toBeLessThanOrEqual(20 ** 2);
    }
  });
});

describe("Nation first structures with a high starting gold", () => {
  const firstOfEach = [
    UnitType.MissileSilo,
    UnitType.SAMLauncher,
    UnitType.Port,
    UnitType.Factory,
    UnitType.City,
  ];

  it.each([
    [Difficulty.Impossible, 1_000_000_000, firstOfEach],
    [Difficulty.Hard, 25_000_000, firstOfEach],
    [Difficulty.Impossible, 5_000_000, [UnitType.SAMLauncher]],
    [Difficulty.Medium, 1_000_000_000, [UnitType.City]],
  ])(
    "%s starting with %i builds %j first, without upgrading",
    (difficulty, startingGold, first) => {
      const { game, behavior, built, upgraded } = setupCoast(
        { difficulty, gameMode: GameMode.FFA, startingGold },
        { size: 200 },
      );
      game.endSpawnPhase();
      for (let i = 0; i < first.length; i++) {
        behavior.handleStructures();
        // The first tick inits the construction, the second places the structure
        game.executeNextTick();
        game.executeNextTick();
      }
      expect(built()).toEqual(first);
      expect(upgraded()).toEqual([]);
    },
  );
});

describe("Nation nuke reserve from a high starting gold", () => {
  function richNation(difficulty: Difficulty, nukes = 0, seconds = 600) {
    const setup = setupCoast(
      { difficulty, gameMode: GameMode.FFA, startingGold: 1_000_000_000 },
      { size: 200 },
    );
    const { game, nation, cities, behavior } = setup;
    cities(2);
    for (let i = 0; i < nukes; i++) {
      nation.buildUnit(UnitType.HydrogenBomb, game.ref(5, 5), {
        targetTile: game.ref(150, 5),
        trajectory: [],
      });
    }
    game.endSpawnPhase();
    vi.spyOn(game, "elapsedGameSeconds").mockReturnValue(seconds);
    const spendAll = () => {
      for (let i = 0; i < 200; i++) {
        behavior.handleStructures();
        game.executeNextTick();
      }
    };
    return { ...setup, spendAll };
  }

  // On top of the 30M saved for five hydrogen bombs; bought bombs count at 8M each
  it.each([
    [Difficulty.Hard, 0, 60_000_000n],
    [Difficulty.Impossible, 0, 100_000_000n],
    [Difficulty.Impossible, 10, 20_000_000n],
  ])(
    "%s with %i hydrogen bombs bought keeps %i for nukes",
    (difficulty, nukes, reserve) => {
      const { nation, spendAll } = richNation(difficulty, nukes);
      spendAll();
      expect(nation.gold()).toBeGreaterThanOrEqual(reserve);
      expect(nation.gold()).toBeLessThan(reserve + 39_000_000n);
    },
  );

  // Hard & Impossible get the first 10M at once, the rest over four minutes
  it.each([
    [30, 866_250_000n],
    [180, 247_500_000n],
  ])("Impossible after %is still keeps %i", (seconds, kept) => {
    const { nation, spendAll } = richNation(Difficulty.Impossible, 0, seconds);
    spendAll();
    expect(nation.gold()).toBeGreaterThanOrEqual(kept);
    expect(nation.gold()).toBeLessThan(kept + 31_000_000n);
  });

  // Every MIRV launched, by anyone, raises the price of the next
  it("Impossible takes a MIRV it bought off its reserve at the lowest MIRV price", () => {
    const { game, nation, behavior } = richNation(Difficulty.Impossible);
    nation.buildUnit(UnitType.MIRV, game.ref(5, 5), {
      targetTile: game.ref(150, 5),
    });
    game.recordMirvLaunch();
    game.recordMirvLaunch();
    expect(behavior["nukeReserve"]()).toBe(100_000_000n - 15_000_000n);
  });

  it.each([
    [Difficulty.Easy, 3],
    [Difficulty.Impossible, 7],
  ])("%s wants up to %i missile silo levels", (difficulty, levels) => {
    const { behavior } = richNation(difficulty);
    expect(behavior["levelsDue"](UnitType.MissileSilo, 100, true)).toBe(levels);
  });

  // A player's airports only trade with those of other countries
  it.each([
    [Difficulty.Easy, 2],
    [Difficulty.Medium, 1],
    [Difficulty.Hard, 2],
    [Difficulty.Impossible, 3],
  ])("%s with 10 cities wants %i airport levels", (difficulty, levels) => {
    const { behavior } = richNation(difficulty);
    expect(behavior["levelsDue"](UnitType.Airport, 10, true)).toBe(levels);
  });

  // An airborne assault leaves from two bases, and cities are few on Easy
  it("only Easy's biggest nations want two airports whatever their cities", () => {
    const { game, nation, behavior } = richNation(Difficulty.Easy);
    const due = () => behavior["levelsDue"](UnitType.Airport, 6, true);
    expect(due()).toBe(2);
    nation.buildUnit(UnitType.Airport, game.ref(5, 100), {});
    expect(due()).toBe(1);
    for (let i = 0; i < 5; i++) {
      const bigger = game.addPlayer(
        new PlayerInfo(`big${i}`, PlayerType.Nation, null, `big${i}_id`),
      );
      bigger.conquer(game.ref(195, i));
      vi.spyOn(bigger, "numTilesOwned").mockReturnValue(1_000_000);
    }
    expect(due()).toBe(-1);
  });
});

describe("A nation's second airport", () => {
  // Dense enough to raise what it has rather than build
  function withAirport(difficulty: Difficulty, cityLevels: number) {
    const setup = setupCoast({ difficulty, gameMode: GameMode.FFA });
    const { game, nation, cities } = setup;
    cities(1);
    const [city] = nation.units(UnitType.City);
    for (let i = 1; i < cityLevels; i++) city.increaseLevel();
    const airport = nation.buildUnit(UnitType.Airport, game.ref(10, 90), {});
    nation.addGold(100_000_000n);
    return { ...setup, airport };
  }

  it.each([
    [Difficulty.Easy, 20],
    [Difficulty.Medium, 14],
    [Difficulty.Hard, 8],
    [Difficulty.Impossible, 7],
  ])("%s with %i cities: another building, not a level", (difficulty, n) => {
    const { game, nation, behavior, built, upgraded } = withAirport(
      difficulty,
      n,
    );
    expect(behavior["maybeSpawnStructure"](UnitType.Airport)).toBe(true);
    expect(built()).toEqual([UnitType.Airport]);
    expect(upgraded()).toEqual([]);
    // The third is a level again
    nation.buildUnit(UnitType.Airport, game.ref(10, 50), {});
    expect(behavior["maybeSpawnStructure"](UnitType.Airport)).toBe(true);
    expect(upgraded()).toHaveLength(1);
  });

  it("with no room for it, raises the first one from Medium up", () => {
    for (const [difficulty, levels] of [
      [Difficulty.Easy, 0],
      [Difficulty.Medium, 1],
      [Difficulty.Impossible, 1],
    ] as const) {
      const { behavior, built, upgraded } = withAirport(difficulty, 14);
      vi.spyOn(behavior["placement"], "spawnTile").mockReturnValue(null);
      behavior["maybeSpawnStructure"](UnitType.Airport);
      expect(built()).toEqual([]);
      expect(upgraded()).toHaveLength(levels);
    }
  });

  it("one of the biggest on Easy misses it even with a level-2 airport", () => {
    const { behavior, airport } = withAirport(Difficulty.Easy, 6);
    airport.increaseLevel();
    expect(behavior["levelsDue"](UnitType.Airport, 6, true)).toBe(1);
  });
});

// After first saving up five hydrogen bombs (30M), structures pause every other 15s
// until twice that is saved
describe("Nation structure pauses after saving up", () => {
  it.each([
    [40_000_000n, true],
    [80_000_000n, false],
  ])("with %i gold, pauses: %s", (gold, paused) => {
    const { game, nation, behavior } = setupCoast({
      difficulty: Difficulty.Hard,
      gameMode: GameMode.FFA,
    });
    nation.addGold(gold);
    expect(behavior["isInPostSaveUpBlockedPhase"]()).toBe(false);
    behavior["_postSaveUpStartTick"] = game.ticks() - 150;
    expect(behavior["isInPostSaveUpBlockedPhase"]()).toBe(paused);
  });
});

describe("SovNation structures", () => {
  it.each([
    Difficulty.Easy,
    Difficulty.Medium,
    Difficulty.Hard,
    Difficulty.Impossible,
  ])(
    "%s builds farms and an airport once its cities need them",
    (difficulty) => {
      const { game, nation, behavior, cities, built } = setupCoast({
        difficulty,
        gameMode: GameMode.FFA,
      });
      cities(4);
      nation.buildUnit(UnitType.Port, game.ref(24, 50), {});
      nation.addGold(1_000_000_000n);
      game.endSpawnPhase();
      for (let i = 0; i < 60; i++) {
        behavior.handleStructures();
        game.executeNextTick();
      }
      expect(built()).toContain(UnitType.Farm);
      expect(built()).toContain(UnitType.Airport);
    },
  );

  // Six cities want a launcher at every level but Easy, nine there
  it.each([
    [Difficulty.Easy, 9],
    [Difficulty.Medium, 6],
    [Difficulty.Hard, 6],
    [Difficulty.Impossible, 6],
  ])(
    "%s builds SAM launchers five minutes before the first bombs, or once a rival has a silo",
    (difficulty, count) => {
      const sams = (minute: number, rivalSilo = false) => {
        const { game, nation, behavior, built } = setupCoast(
          { difficulty, gameMode: GameMode.FFA },
          { size: 200 },
        );
        (game.config() as TestConfig).setEndgameMinute(30);
        for (let i = 0; i < count; i++) {
          nation.buildUnit(UnitType.City, game.ref(5, 10 + 20 * i), {});
        }
        if (rivalSilo) {
          game
            .player("other_id")
            .buildUnit(UnitType.MissileSilo, game.ref(180, 50), {});
        }
        nation.addGold(100_000_000n);
        game.endSpawnPhase();
        vi.spyOn(game, "elapsedGameSeconds").mockReturnValue(minute * 60);
        for (let i = 0; i < 40; i++) {
          behavior.handleStructures();
          game.executeNextTick();
          game.executeNextTick();
        }
        return built().filter((type) => type === UnitType.SAMLauncher).length;
      };
      expect(sams(15)).toBe(0);
      expect(sams(26)).toBeGreaterThan(0);
      expect(sams(15, true)).toBeGreaterThan(0);
    },
  );

  it("looks for a place for its airport and its silo once they can be built", () => {
    const looked = (minute: number) => {
      const { game, nation, behavior, cities } = setupCoast({
        difficulty: Difficulty.Impossible,
        gameMode: GameMode.FFA,
      });
      (game.config() as TestConfig).setEndgameMinute(30);
      cities(4);
      nation.addGold(100_000_000n);
      game.endSpawnPhase();
      vi.spyOn(game, "elapsedGameSeconds").mockReturnValue(minute * 60);
      const look = vi.spyOn(behavior["placement"], "spawnTile");
      for (let i = 0; i < 60; i++) {
        behavior.handleStructures();
        game.executeNextTick();
      }
      return look.mock.calls.map(([type]) => type);
    };
    const early = looked(20);
    expect(early).toContain(UnitType.Farm);
    expect(early).not.toContain(UnitType.Airport);
    expect(early).not.toContain(UnitType.MissileSilo);
    const late = looked(30);
    expect(late).toContain(UnitType.Airport);
    expect(late).toContain(UnitType.MissileSilo);
  });
});
