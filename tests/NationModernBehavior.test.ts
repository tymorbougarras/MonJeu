import {
  Difficulty,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { GameMapType } from "@sovnation/engine-api/game/Maps.gen";
import { RESOURCE_TYPES } from "@sovnation/engine-lib/game/Resources";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { ArmyExecution } from "@sovnation/engine/execution/ArmyExecution";
import { ArmyFieldExecution } from "@sovnation/engine/execution/ArmyFieldExecution";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import { BorderGarrisonExecution } from "@sovnation/engine/execution/BorderGarrisonExecution";
import { ConstructionExecution } from "@sovnation/engine/execution/ConstructionExecution";
import { NationModernBehavior } from "@sovnation/engine/execution/nation/NationModernBehavior";
import { wantedResourceSite } from "@sovnation/engine/execution/nation/NationResources";
import { NationSavings } from "@sovnation/engine/execution/nation/NationSavings";
import { NationStructureBehavior } from "@sovnation/engine/execution/nation/NationStructureBehavior";
import { armyField } from "@sovnation/engine/game/ArmyField";
import { Game, Player } from "@sovnation/engine/game/Game";
import { createGame, L, W } from "./core/pathfinding/_fixtures";
import { setup } from "./util/Setup";
import { TestConfig } from "./util/TestConfig";
import { executeTicks } from "./util/utils";

/** Nations use armies, carriers and submarines by difficulty. */
let game: Game;
let nation: Player;
let enemy: Player;

async function start(difficulty: Difficulty, map: string) {
  game = await setup(
    map,
    { infiniteGold: true, instantBuild: true, difficulty },
    [
      new PlayerInfo("nation", PlayerType.Nation, null, "nation_id"),
      new PlayerInfo("enemy", PlayerType.Human, null, "enemy_id"),
    ],
  );
  nation = game.player("nation_id");
  enemy = game.player("enemy_id");
  game.addExecution(new ArmyFieldExecution());
}

function own(p: Player, x0: number, x1: number, y0: number, y1: number) {
  for (let x = x0; x < x1; x++) {
    for (let y = y0; y < y1; y++) {
      if (game.isLand(game.ref(x, y))) p.conquer(game.ref(x, y));
    }
  }
}

describe("NationModernBehavior", () => {
  /**
   * The enemy comes at the border at y, where the nation has nobody: its army
   * stands in the north, and the enemy's far from there. Until the enemy is there if `there`.
   */
  async function attackedAt(difficulty: Difficulty, y: number, there: boolean) {
    await start(difficulty, "big_plains");
    own(nation, 0, 100, 0, 200);
    own(enemy, 100, 200, 0, 200);
    nation.addTroops(500_000);
    enemy.addTroops(500_000);
    // Past the first field step, so the mass stands somewhere.
    executeTicks(game, 12);
    const field = armyField(game)!;
    const north = game.ref(95, 20);
    const inland = game.ref(190, 100);
    for (const [p, at] of [
      [nation, north],
      [enemy, inland],
    ] as const) {
      field.deposit(p, at, field.take(p, at, Infinity, Infinity));
    }
    game.addExecution(
      new AttackExecution(
        100_000,
        enemy,
        nation.id(),
        null,
        true,
        game.ref(99, y),
      ),
    );
    const arrived = () => {
      const [attack] = nation.incomingAttacks();
      return attack === undefined
        ? 0
        : (field.columns.of(enemy.smallID(), attack.id())?.atFront() ?? 0);
    };
    executeTicks(game, 2);
    for (let i = 0; there && i < 400 && arrived() < 50_000; i++) {
      executeTicks(game, 1);
    }
    expect(arrived() >= 50_000).toBe(there);
  }

  /** Where the nation walks soldiers by hand (G) in `acts` decisions, and how many. */
  function marches(acts: number): { y: number; troops: number }[] {
    const act = vi.spyOn(game, "addExecution");
    const behavior = new NationModernBehavior(
      new PseudoRandom(1),
      game,
      nation,
    );
    for (let i = 0; i < acts; i++) {
      behavior.act();
      executeTicks(game, 1);
    }
    const orders = act.mock.calls
      .map((c) => c[0])
      .filter((e) => e instanceof ArmyExecution)
      .map((e) => ({ y: game.y(e["targetTile"]), troops: e["troops"] ?? 0 }));
    act.mockRestore();
    return orders;
  }

  test.each([
    [Difficulty.Medium, true],
    [Difficulty.Hard, false],
    [Difficulty.Impossible, false],
  ])(
    "%s walks its soldiers to the attacked front, once the enemy is there: %s",
    async (difficulty, there) => {
      await attackedAt(difficulty, 150, there);
      const sent = marches(5);
      expect(sent.length).toBeGreaterThan(0);
      for (const { y, troops } of sent) {
        expect(Math.abs(y - 150)).toBeLessThanOrEqual(10);
        expect(troops).toBeLessThanOrEqual(nation.troops() * 0.4);
      }
    },
  );

  test("Medium doesn't see it coming, and Easy leaves it to its guard", async () => {
    await attackedAt(Difficulty.Medium, 150, false);
    expect(marches(3)).toHaveLength(0);
    await attackedAt(Difficulty.Easy, 150, true);
    expect(marches(30)).toHaveLength(0);
  });

  test("sends no more than what is missing there", async () => {
    await attackedAt(Difficulty.Impossible, 20, true);
    expect(marches(5)).toHaveLength(0);
  });

  test("spreads its army on its borders (H) when all is quiet, not while a column sets off", async () => {
    await start(Difficulty.Easy, "big_plains");
    own(nation, 0, 100, 0, 200);
    own(enemy, 100, 200, 0, 200);
    nation.addTroops(500_000);
    enemy.addTroops(500_000);
    executeTicks(game, 12);
    const behavior = new NationModernBehavior(
      new PseudoRandom(1),
      game,
      nation,
    );
    const spreads = (acts: number) => {
      const add = vi.spyOn(game, "addExecution");
      for (let i = 0; i < acts; i++) behavior.act();
      const n = add.mock.calls.filter(
        ([e]) => e instanceof BorderGarrisonExecution,
      ).length;
      add.mockRestore();
      return n;
    };
    expect(spreads(60)).toBeGreaterThan(0);
    game.addExecution(new AttackExecution(100_000, nation, enemy.id()));
    executeTicks(game, 2);
    const [column] = armyField(game)!.field(nation).columns;
    expect(column.coming()).toBeGreaterThan(0);
    expect(spreads(60)).toBe(0);
  });

  test.each(Object.values(Difficulty))(
    "%s guards a threatened port with a coastal battery",
    async (difficulty) => {
      await start(difficulty, "half_land_half_ocean");
      // The test map's coast is only 16 tiles long.
      vi.spyOn(game.config(), "structureMinDist").mockReturnValue(4);
      own(nation, 0, 8, 0, 16);
      nation.buildUnit(UnitType.Port, game.ref(7, 8), {});
      nation.addGold(100_000_000n);
      enemy.buildUnit(UnitType.Warship, game.ref(12, 8), {
        patrolTile: game.ref(12, 8),
      });
      const behavior = new NationModernBehavior(
        new PseudoRandom(3),
        game,
        nation,
      );
      // Nations act every few ticks, never on two ticks in a row (a queued
      // structure only stands the tick after).
      for (let i = 0; i < 80; i++) {
        behavior.act();
        executeTicks(game, 2);
      }
      const batteries = nation.units(UnitType.CoastalBattery);
      expect(batteries).toHaveLength(1);
      expect(batteries[0].level()).toBe(1);
    },
  );

  /**
   * The nation holds the west coast with two ports, too far apart for one
   * battery to guard both, and the enemy the east one.
   */
  function twoPorts(difficulty: Difficulty) {
    const width = 160;
    const height = 160;
    const grid: string[] = [];
    for (let i = 0; i < width * height; i++) {
      grid.push(i % width < 30 || i % width >= 130 ? L : W);
    }
    game = createGame(
      { width, height, grid },
      { difficulty, instantBuild: true },
    );
    const add = (id: string, type: PlayerType) =>
      game.addPlayer(new PlayerInfo(id, type, null, `${id}_id`));
    nation = add("nation", PlayerType.Nation);
    enemy = add("enemy", PlayerType.Human);
    own(nation, 0, 30, 0, height);
    own(enemy, 130, width, 0, height);
    nation.buildUnit(UnitType.Port, game.ref(29, 20), {});
    nation.buildUnit(UnitType.Port, game.ref(29, 140), {});
    nation.addGold(10_000_000n);
    game.endSpawnPhase();
    const savings = new NationSavings(new PseudoRandom(3), game, nation);
    const behavior = new NationModernBehavior(
      new PseudoRandom(3),
      game,
      nation,
      savings,
    );
    const act = (times: number) => {
      for (let i = 0; i < times; i++) {
        behavior.act();
        executeTicks(game, 2);
      }
    };
    const levels = () =>
      nation.units(UnitType.CoastalBattery).map((b) => b.level());
    return { savings, act, levels };
  }

  function warship(x: number, y: number) {
    const tile = game.ref(x, y);
    enemy.buildUnit(UnitType.Warship, tile, { patrolTile: tile });
  }

  function boat(landing: number, x = 60, y = 20) {
    enemy.buildUnit(UnitType.TransportShip, game.ref(x, y), {
      troops: 100,
      targetTile: landing,
    });
  }

  /** A boat for the shore `away` tiles south of the nation's first battery. */
  function boatBeside(away: number) {
    const [battery] = nation.units(UnitType.CoastalBattery);
    const y = game.y(battery.tile()) + away;
    boat(game.ref(29, y), 60, y);
  }

  test("Impossible guards every threatened port, and doesn't raise a battery for ships that pass", () => {
    const { act, levels } = twoPorts(Difficulty.Impossible);
    warship(40, 20);
    warship(40, 140);
    for (let i = 0; i < 200 && levels().length < 2; i++) act(1);
    act(100);
    expect(levels()).toEqual([1, 1]);
  });

  test.each([
    [Difficulty.Easy, 30, 1],
    [Difficulty.Easy, 44, 1],
    [Difficulty.Medium, 44, 1],
    [Difficulty.Hard, 44, 2],
    [Difficulty.Impossible, 30, 1],
    [Difficulty.Impossible, 44, 2],
    [Difficulty.Impossible, 60, 1],
  ])(
    "%s, a boat landing %i tiles from its battery: level %i",
    (difficulty, away, level) => {
      const { act, levels } = twoPorts(difficulty);
      warship(40, 20);
      for (let i = 0; i < 200 && levels().length < 1; i++) act(1);
      expect(levels()).toEqual([1]);
      boatBeside(away);
      act(60);
      expect(levels()[0]).toBe(level);
    },
  );

  test("a battery is not raised with the gold set aside for something else", () => {
    const { savings, act, levels } = twoPorts(Difficulty.Impossible);
    warship(40, 20);
    act(40);
    expect(levels()).toEqual([1]);
    boatBeside(44);
    act(40);
    expect(levels()[0]).toBe(2);
    nation.units(UnitType.CoastalBattery)[0].decreaseLevel();
    nation.removeGold(nation.gold() - 2_000_000n);
    savings.restore({
      goalType: UnitType.AircraftCarrier,
      goalSince: 0,
      fund: 1_900_000n,
      earned: null,
    });
    act(40);
    expect(levels()[0]).toBe(1);
  });

  test("a battery answers a boat coming to its shore or a warship close to a port, not what sails by", () => {
    const guarded = (threat: () => void, difficulty = Difficulty.Medium) => {
      const { act, levels } = twoPorts(difficulty);
      threat();
      act(40);
      return levels().length > 0;
    };
    expect(guarded(() => warship(55, 20))).toBe(false);
    expect(guarded(() => warship(40, 20))).toBe(true);
    expect(guarded(() => boat(game.ref(130, 60)))).toBe(false);
    expect(guarded(() => boat(game.ref(29, 40)))).toBe(true);
    // The better players don't wait for them to be there.
    expect(guarded(() => warship(55, 20), Difficulty.Hard)).toBe(true);
    expect(guarded(() => warship(95, 20), Difficulty.Hard)).toBe(false);
    const farBoat = () => boat(game.ref(29, 80), 125, 80);
    expect(guarded(farBoat)).toBe(false);
    expect(guarded(farBoat, Difficulty.Impossible)).toBe(true);
  });

  test.each([
    [Difficulty.Medium, UnitType.City],
    [Difficulty.Hard, UnitType.CoastalBattery],
    [Difficulty.Impossible, UnitType.CoastalBattery],
  ])("%s, a warship off its port, first buys a %s", (difficulty, first) => {
    twoPorts(difficulty);
    const structures = new NationStructureBehavior(
      new PseudoRandom(7),
      game,
      nation,
    );
    structures["placementsCount"] = 1;
    const price = game.unitInfo(UnitType.CoastalBattery).cost(game, nation);
    nation.removeGold(nation.gold() - price + 10_000n);
    const add = vi.spyOn(game, "addExecution");
    const ordered = () => {
      add.mockClear();
      structures["doHandleStructures"]();
      return add.mock.calls.map(
        ([e]) => (e as ConstructionExecution)["constructionType"],
      );
    };
    warship(55, 20);
    const waits = first === UnitType.CoastalBattery;
    // Not quite enough for a battery, but enough for a city.
    expect(ordered()).toEqual(waits ? [] : [first]);
    nation.addGold(10_000n);
    if (waits) expect(ordered()).toEqual([first]);
  });

  test.each([
    [Difficulty.Easy, 1],
    [Difficulty.Medium, 2],
    [Difficulty.Hard, 3],
    [Difficulty.Impossible, 4],
  ])(
    "%s opens %i resource sites on the land it holds",
    async (difficulty, expected) => {
      game = await setup(
        "big_plains",
        { gameMap: GameMapType.World4000, instantBuild: true, difficulty },
        [new PlayerInfo("nation", PlayerType.Nation, null, "nation_id")],
      );
      nation = game.player("nation_id");
      // Wild land all around: its borders tell where its land lies.
      own(nation, 1, 199, 1, 199);
      nation.addGold(1_000_000_000n);
      const behavior = new NationModernBehavior(
        new PseudoRandom(5),
        game,
        nation,
      );
      const structures = new NationStructureBehavior(
        new PseudoRandom(5),
        game,
        nation,
      );
      const sites = () =>
        RESOURCE_TYPES.reduce((n, t) => n + nation.units(t).length, 0);
      const act = (times: number) => {
        for (let i = 0; i < times; i++) {
          // Not while its cities are counted
          if (nation.unitsOwned(UnitType.City) > 0) {
            structures.handleStructures();
          }
          behavior.act();
          executeTicks(game, 2);
        }
      };
      // Its first cities come first.
      act(20);
      expect(sites()).toBe(0);
      for (let i = 0; i < 5; i++) {
        nation.buildUnit(UnitType.City, game.ref(100, 10 + 40 * i), {});
      }
      act(100);
      expect(sites()).toBe(expected);
    },
  );

  test("holds its gold for a resource site it can soon afford, then buys it first", async () => {
    game = await setup(
      "big_plains",
      { gameMap: GameMapType.World4000, difficulty: Difficulty.Hard },
      [new PlayerInfo("nation", PlayerType.Nation, null, "nation_id")],
    );
    nation = game.player("nation_id");
    own(nation, 1, 199, 1, 199);
    for (let i = 0; i < 4; i++) {
      nation.buildUnit(UnitType.City, game.ref(100, 10 + 40 * i), {});
    }
    // Landlocked, its first factory comes before all else.
    nation.buildUnit(UnitType.Factory, game.ref(100, 185), {});
    const structures = new NationStructureBehavior(
      new PseudoRandom(7),
      game,
      nation,
    );
    // Rich enough for another building, and for a site within two minutes of income.
    nation.addGold(400_000n);
    expect(wantedResourceSite(game, nation)).not.toBeNull();
    const add = vi.spyOn(game, "addExecution");
    expect(structures["doHandleStructures"]()).toBe(false);
    expect(add).not.toHaveBeenCalled();
    // It has the gold: the site comes before the farm that is due.
    nation.addGold(600_000n);
    const { type } = wantedResourceSite(game, nation)!;
    expect(structures["doHandleStructures"]()).toBe(true);
    new NationModernBehavior(new PseudoRandom(7), game, nation).act();
    const ordered = add.mock.calls.map(
      ([e]) => (e as ConstructionExecution)["constructionType"],
    );
    expect(ordered).toEqual([type]);
    add.mockClear();
    // Two minutes of its income no longer pay for one: it builds instead.
    nation.removeGold(nation.gold());
    vi.spyOn(nation, "goldEarned").mockReturnValue(1000n);
    nation.addGold(400_000n);
    expect(wantedResourceSite(game, nation)).toBeNull();
    expect(structures["doHandleStructures"]()).toBe(true);
  });

  test.each([
    [UnitType.MissileSilo, UnitType.MissileSilo],
    [UnitType.SAMLauncher, UnitType.SAMLauncher],
    // The silo its MIRV would leave from was destroyed
    [UnitType.MIRV, UnitType.MissileSilo],
  ] as const)(
    "a site does not hold back what a nation that saves up for a %s builds first: a %s",
    async (goalType, type) => {
      game = await setup(
        "big_plains",
        { gameMap: GameMapType.World4000, difficulty: Difficulty.Impossible },
        [new PlayerInfo("nation", PlayerType.Nation, null, "nation_id")],
      );
      nation = game.player("nation_id");
      own(nation, 1, 199, 1, 199);
      for (let i = 0; i < 4; i++) {
        nation.buildUnit(UnitType.City, game.ref(100, 10 + 40 * i), {});
      }
      nation.buildUnit(UnitType.Factory, game.ref(100, 185), {});
      const structures = new NationStructureBehavior(
        new PseudoRandom(7),
        game,
        nation,
      );
      const price = game.unitInfo(type).cost(game, nation);
      nation.addGold(price + 10_000n);
      structures.savings.restore({
        goalType,
        goalSince: 0,
        fund: price,
        earned: null,
      });
      expect(wantedResourceSite(game, nation)).not.toBeNull();
      const add = vi.spyOn(game, "addExecution");
      expect(structures["doHandleStructures"]()).toBe(true);
      expect(add).toHaveBeenCalledWith(
        expect.objectContaining({ constructionType: type }),
      );
    },
  );

  test("wants uranium first while it opens the endgame well before the others get it", async () => {
    const wanted = async (difficulty: Difficulty, minute: number) => {
      const infos = Array.from({ length: 2 }, (_, i) => `n${i}`).map(
        (id) => new PlayerInfo(id, PlayerType.Nation, null, id),
      );
      game = await setup(
        "big_plains",
        { gameMap: GameMapType.World4000, difficulty },
        infos,
      );
      (game.config() as TestConfig).setEndgameMinute(30);
      vi.spyOn(game, "elapsedGameSeconds").mockReturnValue(minute * 60);
      return infos.map(({ id }) => {
        nation = game.player(id);
        // Kazakhstan's uranium, Siberia's gas and what lies around
        own(nation, 110, 145, 25, 60);
        for (let i = 0; i < 5; i++) {
          nation.buildUnit(UnitType.City, game.ref(112, 27 + 7 * i), {});
        }
        nation.addGold(10_000_000n);
        return wantedResourceSite(game, nation)?.type;
      });
    };
    const uranium = UnitType.UraniumMine;
    expect(await wanted(Difficulty.Impossible, 15)).toEqual([uranium, uranium]);
    expect(await wanted(Difficulty.Hard, 26)).toEqual([uranium, uranium]);
    expect(await wanted(Difficulty.Medium, 15)).toContain(uranium);
    // One nation in two on Medium, and never so near the endgame, or on Easy
    expect(new Set(await wanted(Difficulty.Medium, 15)).size).toBe(2);
    expect(await wanted(Difficulty.Impossible, 28)).not.toContain(uranium);
    expect(await wanted(Difficulty.Easy, 15)).not.toContain(uranium);
    // The first one is not finished yet: a second one would open nothing more
    await wanted(Difficulty.Impossible, 15);
    const { tile } = wantedResourceSite(game, nation)!;
    game.addExecution(new ConstructionExecution(nation, uranium, tile));
    executeTicks(game, 3);
    expect(nation.units(uranium)[0]?.isUnderConstruction()).toBe(true);
    expect(wantedResourceSite(game, nation)?.type).not.toBe(uranium);
  });
});
