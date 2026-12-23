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
import { armyField, OrderKind } from "@sovnation/engine/game/ArmyField";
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

function orders(p: Player) {
  return armyField(game)?.field(p).orders ?? [];
}

function own(p: Player, x0: number, x1: number, y0: number, y1: number) {
  for (let x = x0; x < x1; x++) {
    for (let y = y0; y < y1; y++) {
      if (game.isLand(game.ref(x, y))) p.conquer(game.ref(x, y));
    }
  }
}

describe("NationModernBehavior", () => {
  test("Medium brings its mass to an incoming attack", async () => {
    await start(Difficulty.Medium, "big_plains");
    own(nation, 0, 100, 0, 200);
    own(enemy, 100, 200, 0, 200);
    nation.addTroops(500_000);
    enemy.addTroops(500_000);
    // Past the first field step, so the mass stands somewhere.
    executeTicks(game, 12);
    game.addExecution(
      new AttackExecution(100_000, enemy, nation.id(), null, true),
    );
    // The attack opens once the enemy's mass reaches the border.
    for (let i = 0; i < 400 && nation.incomingAttacks().length === 0; i++) {
      executeTicks(game, 1);
    }
    expect(nation.incomingAttacks().length).toBeGreaterThan(0);
    new NationModernBehavior(new PseudoRandom(1), game, nation).act();
    executeTicks(game, 2);
    expect(orders(nation).length).toBeGreaterThan(0);
    expect(nation.units(UnitType.Army)).toHaveLength(0);
  });

  test("Easy spreads its army on its borders (H), and sometimes brings a little of it where it is attacked", async () => {
    await start(Difficulty.Easy, "big_plains");
    own(nation, 0, 100, 0, 200);
    own(enemy, 100, 200, 0, 200);
    nation.addTroops(500_000);
    enemy.addTroops(500_000);
    executeTicks(game, 12);
    game.addExecution(
      new AttackExecution(100_000, enemy, nation.id(), null, true),
    );
    // The attack opens once the enemy's mass reaches the border.
    for (let i = 0; i < 400 && nation.incomingAttacks().length === 0; i++) {
      executeTicks(game, 1);
    }
    expect(nation.incomingAttacks().length).toBeGreaterThan(0);
    // Its army stands far from the border (else H settles it at once).
    const field = armyField(game)!;
    const f = field.field(nation);
    let all = 0;
    for (const v of f.rest.values()) all += v;
    f.rest.clear();
    f.rest.set(field.cellOf(game.ref(10, 100)), all);
    const behavior = new NationModernBehavior(
      new PseudoRandom(1),
      game,
      nation,
    );
    let spread = 0;
    let marched = 0;
    for (let i = 0; i < 60; i++) {
      behavior.act();
      executeTicks(game, 1);
      const o = orders(nation);
      // One march at a time, with a tenth of the army.
      const moves = o.filter((x) => x.kind === OrderKind.Move);
      expect(moves.length).toBeLessThanOrEqual(1);
      for (const move of moves) {
        let carried = 0;
        for (const v of move.carried.values()) carried += v;
        expect(carried).toBeLessThanOrEqual(nation.troops() * 0.12);
        marched++;
      }
      if (o.some((x) => x.kind === OrderKind.Spread)) spread++;
    }
    expect(spread).toBeGreaterThan(0);
    expect(marched).toBeGreaterThan(0);
  });

  /** Where the nation's marches (G) go, by the border at x = 100. */
  function marchesTo(): number[] {
    const act = vi.spyOn(game, "addExecution");
    const behavior = new NationModernBehavior(
      new PseudoRandom(1),
      game,
      nation,
    );
    for (let i = 0; i < 5; i++) behavior.act();
    const goals = act.mock.calls
      .map((c) => c[0])
      .filter((e) => e instanceof ArmyExecution)
      .map((e) => game.y(e["targetTile"]));
    act.mockRestore();
    return goals;
  }

  test.each([20, 180])(
    "Medium marches to the blow, on it or its own (y = %i)",
    async (y) => {
      for (const defends of [true, false]) {
        await start(Difficulty.Medium, "big_plains");
        own(nation, 0, 100, 0, 200);
        own(enemy, 100, 200, 0, 200);
        nation.addTroops(500_000);
        enemy.addTroops(500_000);
        executeTicks(game, 12);
        const [from, on] = defends ? [enemy, nation] : [nation, enemy];
        const front = game.ref(defends ? 99 : 100, y);
        game.addExecution(
          new AttackExecution(50_000, from, on.id(), null, true, front),
        );
        for (let i = 0; i < 400 && from.outgoingAttacks().length === 0; i++) {
          executeTicks(game, 1);
        }
        const goals = marchesTo();
        expect(goals.length).toBeGreaterThan(0);
        for (const goal of goals) {
          expect(Math.abs(goal - y)).toBeLessThanOrEqual(10);
        }
      }
    },
  );

  test("no army is sent to a beach overseas", () => {
    const grid: string[] = [];
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 160; x++) grid.push(x < 64 || x >= 96 ? L : W);
    }
    game = createGame(
      { width: 160, height: 64, grid },
      { difficulty: Difficulty.Impossible },
    );
    game.endSpawnPhase();
    game.addPlayer(new PlayerInfo("n", PlayerType.Nation, null, "nation_id"));
    game.addPlayer(new PlayerInfo("e", PlayerType.Nation, null, "enemy_id"));
    nation = game.player("nation_id");
    enemy = game.player("enemy_id");
    own(nation, 0, 64, 0, 64);
    own(enemy, 96, 160, 0, 64);
    own(nation, 96, 104, 0, 8);
    nation.addTroops(500_000);
    enemy.addTroops(10_000);
    game.addExecution(new ArmyFieldExecution());
    executeTicks(game, 20);
    const field = armyField(game)!;
    const home = game.ref(20, 32);
    field.deposit(nation, home, field.take(nation, home, Infinity, Infinity));
    expect(nation.sharesBorderWith(enemy)).toBe(true);
    expect(marchesTo()).toHaveLength(0);
    // A fifth of its army stands over there, less than the share it marches with.
    const beach = game.ref(98, 4);
    field.deposit(nation, beach, field.take(nation, home, 100_000, Infinity));
    expect(marchesTo().length).toBeGreaterThan(0);
  });

  /** Half its army stands inside its land: the guard walks it to the border. */
  async function onItsWayToTheBorder(difficulty: Difficulty, attack = 0) {
    await start(difficulty, "big_plains");
    own(nation, 0, 100, 0, 200);
    own(enemy, 100, 200, 0, 200);
    nation.addTroops(500_000);
    enemy.addTroops(500_000);
    executeTicks(game, 12);
    if (attack > 0) {
      game.addExecution(
        new AttackExecution(attack, nation, enemy.id(), null, true),
      );
      for (let i = 0; i < 400 && nation.outgoingAttacks().length === 0; i++) {
        executeTicks(game, 1);
      }
      expect(nation.outgoingAttacks().length).toBeGreaterThan(0);
    }
    const field = armyField(game)!;
    const f = field.field(nation);
    let half = 0;
    for (const [cell, troops] of [...f.rest]) {
      f.rest.set(cell, troops / 2);
      half += troops / 2;
    }
    f.rest.set(field.cellOf(game.ref(10, 100)), half);
    const walks = (kind: OrderKind) =>
      orders(nation).some((x) => x.kind === kind);
    for (let i = 0; i < 60 && !walks(OrderKind.Line); i++) {
      executeTicks(game, 1);
    }
    expect(walks(OrderKind.Line)).toBe(true);
    return walks;
  }

  test("Medium brings its mass to the front it attacks, whatever walks to its borders", async () => {
    const walks = await onItsWayToTheBorder(Difficulty.Medium, 100_000);
    expect(nation.outgoingAttacks().length).toBeGreaterThan(0);
    new NationModernBehavior(new PseudoRandom(1), game, nation).act();
    executeTicks(game, 2);
    expect(walks(OrderKind.Move)).toBe(true);
  });

  test("Easy spreads its army while a part of it walks to its borders, not while a column gathers", async () => {
    await onItsWayToTheBorder(Difficulty.Easy);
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
    const front = game.ref(99, 100);
    game.addExecution(
      new AttackExecution(400_000, nation, enemy.id(), null, true, front),
    );
    executeTicks(game, 2);
    const [attack] = nation.outgoingAttacks();
    expect(attack.column()!.coming()).toBeGreaterThan(1);
    expect(spreads(60)).toBe(0);
  });

  test("Medium masses its army on the weakest stretch of a weak neighbour", async () => {
    await start(Difficulty.Medium, "big_plains");
    own(nation, 0, 100, 0, 200);
    own(enemy, 100, 200, 0, 200);
    nation.addTroops(500_000);
    enemy.addTroops(50_000);
    executeTicks(game, 30);
    // The enemy holds the north of the shared border, the south is bare.
    const ef = armyField(game)!.field(enemy);
    const total = [...ef.rest.values()].reduce((a, b) => a + b, 0);
    ef.rest.clear();
    ef.rest.set(armyField(game)!.cellOf(game.ref(104, 20)), total);
    ef.posture = [armyField(game)!.cellOf(game.ref(104, 20))];
    ef.postureSpread = false;
    const behavior = new NationModernBehavior(
      new PseudoRandom(5),
      game,
      nation,
    );
    let move = null;
    for (let i = 0; i < 80 && move === null; i++) {
      behavior.act();
      executeTicks(game, 1);
      move = orders(nation).find((x) => x.kind === OrderKind.Move) ?? null;
    }
    expect(move).not.toBeNull();
    // Toward the shared border, away from the enemy's mass in the north.
    expect(game.x(move!.target)).toBeGreaterThanOrEqual(95);
    expect(game.y(move!.target)).toBeGreaterThan(60);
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
