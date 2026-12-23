import {
  Difficulty,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { ConstructionExecution } from "@sovnation/engine/execution/ConstructionExecution";
import { NationEmojiBehavior } from "@sovnation/engine/execution/nation/NationEmojiBehavior";
import { NationWarshipBehavior } from "@sovnation/engine/execution/nation/NationWarshipBehavior";
import { portBlockader } from "@sovnation/engine/execution/PortBlockade";
import { createGame, L, W } from "./core/pathfinding/_fixtures";
import { setup } from "./util/Setup";
import { executeTicks } from "./util/utils";

// 60x10: `nation` owns the land at x < 5, `navy` the land at x >= 55, open water between
describe("Nation warships keep gold for nukes", () => {
  function setupSea(disabledUnits: UnitType[], silo: boolean, kept = 0n) {
    const width = 60;
    const height = 10;
    const grid: string[] = [];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) grid.push(x < 5 || x >= 55 ? L : W);
    }
    const game = createGame(
      { width, height, grid },
      { difficulty: Difficulty.Impossible, disabledUnits },
    );
    // The start protection holds against AI attackers too (SovNation).
    game.endSpawnPhase();
    game.addPlayer(
      new PlayerInfo("nation", PlayerType.Nation, null, "nation_id"),
    );
    game.addPlayer(new PlayerInfo("navy", PlayerType.Nation, null, "navy_id"));
    const nation = game.player("nation_id");
    const navy = game.player("navy_id");
    game.map().forEachTile((tile) => {
      if (!game.map().isLand(tile)) return;
      (game.x(tile) < 5 ? nation : navy).conquer(tile);
    });
    nation.buildUnit(UnitType.Port, game.ref(4, 5), {});
    if (silo) nation.buildUnit(UnitType.MissileSilo, game.ref(1, 5), {});

    const random = new PseudoRandom(42);
    const warships = new NationWarshipBehavior(
      random,
      game,
      nation,
      new NationEmojiBehavior(random, game, nation),
      {
        nukeFund: () => kept,
        keptFromBombs: () => kept,
        savesForBomb: () => false,
        spendNukeFund: () => {},
        spend: () => {},
      },
    );
    const spy = vi.spyOn(game, "addExecution");
    const ordered = () =>
      spy.mock.calls
        .map((c) => c[0])
        .filter(
          (e) =>
            e instanceof ConstructionExecution &&
            e["constructionType"] === UnitType.Warship,
        ).length;
    const setGold = (gold: bigint) => {
      nation.removeGold(nation.gold());
      nation.addGold(gold);
    };
    const price = (type: UnitType, extra = 0) =>
      game.unitInfo(type).cost(game, nation, extra);
    const sinkBoats = () => {
      for (let i = 0; i < 5; i++) {
        const boat = nation.buildUnit(
          UnitType.TransportShip,
          game.ref(20 + i, 5),
          { troops: 100 },
        );
        warships.trackShipsAndRetaliate();
        boat.delete(false, navy);
        warships.trackShipsAndRetaliate();
      }
    };
    return { game, navy, warships, ordered, setGold, price, sinkBoats };
  }

  it.each([
    [
      "with atom bombs disabled, a silo owner keeps it from a sea-lane squad",
      [UnitType.AtomBomb],
      true,
      true,
    ],
    ["without a silo, it spends it", [UnitType.AtomBomb], false, false],
    ["with atom bombs enabled, it spends it", [], true, false],
  ])("%s", (_, disabledUnits, silo, reserves) => {
    const { game, navy, warships, ordered, setGold, price } = setupSea(
      disabledUnits,
      silo,
    );
    const water = game.ref(30, 5);
    const blocker = navy.buildUnit(UnitType.Warship, water, {
      patrolTile: water,
    });
    // Impossible sends one ship more than the blocking fleet
    const needed =
      price(UnitType.Warship) +
      price(UnitType.Warship, 1) +
      (reserves ? price(UnitType.HydrogenBomb) : 0n);
    setGold(needed - 1n);
    warships.clearSeaLane(blocker);
    expect(ordered()).toBe(0);
    setGold(needed);
    warships.clearSeaLane(blocker);
    expect(ordered()).toBe(2);
  });

  it("keeps the gold set aside for a runaway leader from a sea-lane squad", () => {
    const kept = 3_000_000n;
    const { game, navy, warships, ordered, setGold, price } = setupSea(
      [],
      true,
      kept,
    );
    const water = game.ref(30, 5);
    const blocker = navy.buildUnit(UnitType.Warship, water, {
      patrolTile: water,
    });
    const needed = price(UnitType.Warship) + price(UnitType.Warship, 1) + kept;
    setGold(needed - 1n);
    warships.clearSeaLane(blocker);
    expect(ordered()).toBe(0);
    setGold(needed);
    warships.clearSeaLane(blocker);
    expect(ordered()).toBe(2);
  });

  it("keeps it when avenging sunk boats, unlike with atom bombs enabled", () => {
    const disabled = setupSea([UnitType.AtomBomb], true);
    disabled.setGold(disabled.price(UnitType.HydrogenBomb));
    disabled.sinkBoats();
    expect(disabled.ordered()).toBe(0);

    const enabled = setupSea([], true);
    enabled.setGold(enabled.price(UnitType.HydrogenBomb));
    enabled.sinkBoats();
    expect(enabled.ordered()).toBeGreaterThan(0);
  });

  it("spends it to stop an invasion", () => {
    const { game, navy, warships, ordered, setGold, price } = setupSea(
      [UnitType.AtomBomb],
      true,
    );
    setGold(price(UnitType.HydrogenBomb));
    for (let y = 1; y <= 5; y++) {
      navy.buildUnit(UnitType.TransportShip, game.ref(50, y), {
        troops: 100,
        targetTile: game.ref(2, 5),
      });
    }
    for (let i = 0; i < 5; i++) warships.trackShipsAndRetaliate();
    expect(ordered()).toBeGreaterThan(0);
  });
});

test("a nation finds water for its first warship beside a lake its port doesn't open on", () => {
  // Land on the left with a lake in it, open sea on the right.
  const width = 300;
  const height = 200;
  const grid: string[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const lake = x >= 15 && x < 115 && y >= 10 && y < 190;
      grid.push(x < 175 && !lake ? L : W);
    }
  }
  const game = createGame({ width, height, grid }, {});
  game.endSpawnPhase();
  game.addPlayer(new PlayerInfo("nation", PlayerType.Nation, null, "n_id"));
  const nation = game.player("n_id");
  nation.conquer(game.ref(174, 100));
  nation.buildUnit(UnitType.Port, game.ref(174, 100), {});
  nation.addGold(10_000_000n);
  const orders = Array.from({ length: 30 }, (_, seed) => {
    const random = new PseudoRandom(seed);
    vi.spyOn(random, "chance").mockReturnValue(true);
    const emoji = new NationEmojiBehavior(random, game, nation);
    return new NationWarshipBehavior(
      random,
      game,
      nation,
      emoji,
    ).maybeSpawnWarship();
  });
  // Two looks in five fall in the lake: one in a hundred does so five times running.
  expect(orders.filter((ordered) => ordered).length).toBeGreaterThan(26);
});

test.each([
  [Difficulty.Easy, 1],
  [Difficulty.Medium, 2],
  [Difficulty.Hard, 3],
  [Difficulty.Impossible, 4],
])(
  "on %s a rich nation keeps %i warships, stationed together",
  async (difficulty, wanted) => {
    const game = await setup("world", { instantBuild: true, difficulty }, [
      new PlayerInfo("nation", PlayerType.Nation, null, "n_id"),
    ]);
    const nation = game.player("n_id");
    // The coast of Portugal.
    let x = 870;
    while (!game.isShore(game.ref(x, 260)) || game.isWater(game.ref(x, 260)))
      x++;
    nation.conquer(game.ref(x, 260));
    nation.buildUnit(UnitType.Port, game.ref(x, 260), {});
    const random = new PseudoRandom(3);
    const warships = new NationWarshipBehavior(
      random,
      game,
      nation,
      new NationEmojiBehavior(random, game, nation),
    );
    const play = (times: number) => {
      for (let i = 0; i < times; i++) {
        warships.maybeSpawnWarship();
        executeTicks(game, 2);
      }
      return nation.units(UnitType.Warship);
    };
    // Gold in hand but next to no income: one ship is all it can keep up.
    vi.spyOn(nation, "goldEarned").mockReturnValue(0n);
    nation.addGold(100_000_000n);
    expect(play(400)).toHaveLength(1);
    vi.spyOn(nation, "goldEarned").mockReturnValue(1_000_000_000n);
    const fleet = play(400);
    expect(fleet).toHaveLength(wanted);
    const station = fleet[0].warshipState().patrolTile!;
    for (const ship of fleet) {
      expect(
        game.manhattanDist(ship.warshipState().patrolTile!, station),
      ).toBeLessThanOrEqual(60);
    }
    // It replaces a lost ship soon: what it leaves unspent goes to buildings.
    let decisions = 0;
    for (let lost = 0; lost < 10; lost++) {
      nation.units(UnitType.Warship)[wanted - 1].delete(false);
      for (; nation.units(UnitType.Warship).length < wanted; decisions++) {
        play(1);
      }
    }
    if (wanted > 1) expect(decisions / 10).toBeLessThan(12);
  },
);

/** A nation on the coast of Portugal, whose port three ships of `navy` close. */
async function closedPort(difficulty: Difficulty) {
  const game = await setup("world", { instantBuild: true, difficulty }, [
    new PlayerInfo("nation", PlayerType.Nation, null, "n_id"),
    new PlayerInfo("navy", PlayerType.Human, null, "navy_id"),
  ]);
  const nation = game.player("n_id");
  const navy = game.player("navy_id");
  let x = 870;
  while (!game.isShore(game.ref(x, 260)) || game.isWater(game.ref(x, 260))) x++;
  nation.conquer(game.ref(x, 260));
  navy.conquer(game.ref(x + 40, 260));
  const port = nation.buildUnit(UnitType.Port, game.ref(x, 260), {});
  for (const dy of [0, 4, 8]) {
    const tile = game.ref(x - 50, 260 + dy);
    navy.buildUnit(UnitType.Warship, tile, { patrolTile: tile });
  }
  executeTicks(game, 1);
  expect(portBlockader(game, port)).toBe(navy);
  const price = (count: number) =>
    Array.from({ length: count }, (_, i) =>
      game.unitInfo(UnitType.Warship).cost(game, nation, i),
    ).reduce((sum, p) => sum + p, 0n);
  /** Its ships after twenty decisions, with `saved` set aside. */
  const play = (saved: bigint) => {
    const random = new PseudoRandom(3);
    const warships = new NationWarshipBehavior(
      random,
      game,
      nation,
      new NationEmojiBehavior(random, game, nation),
      {
        nukeFund: () => saved,
        keptFromBombs: () => saved,
        savesForBomb: () => false,
        spendNukeFund: () => {},
        spend: () => {},
      },
    );
    for (let i = 0; i < 20; i++) {
      warships.breakBlockade();
      executeTicks(game, 2);
    }
    return nation.units(UnitType.Warship).length;
  };
  return { game, nation, navy, port, price, play };
}

test.each([
  [Difficulty.Easy, 0],
  [Difficulty.Medium, 3],
  [Difficulty.Hard, 3],
  [Difficulty.Impossible, 4],
])(
  "on %s a nation sends %i ships at once against the three that close its port",
  async (difficulty, sent) => {
    const { game, nation, navy, port, price, play } =
      await closedPort(difficulty);
    // Not enough for as many as they are: one by one, they would be sunk.
    nation.addGold(price(2));
    expect(play(0n)).toBe(0);
    nation.addGold(price(sent));
    expect(play(0n)).toBe(sent);
    expect(portBlockader(game, port)).toBe(sent === 0 ? navy : null);
  },
);

test.each([Difficulty.Hard, Difficulty.Impossible])(
  "on %s a nation's home fleet closes no port of a neighbour it isn't at war with",
  async (difficulty) => {
    // A coast on the left, and an island 57 tiles away with its only port.
    const closed: number[] = [];
    for (let seed = 0; seed < 12; seed++) {
      const width = 240;
      const height = 400;
      const grid: string[] = [];
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const island = x >= 77 && x < 87 && y >= 195 && y < 205;
          grid.push(x < 20 || island ? L : W);
        }
      }
      const game = createGame(
        { width, height, grid },
        { difficulty, instantBuild: true },
      );
      game.endSpawnPhase();
      for (const id of ["nation", "island"]) {
        game.addPlayer(new PlayerInfo(id, PlayerType.Nation, null, id));
      }
      const nation = game.player("nation");
      const island = game.player("island");
      nation.conquer(game.ref(19, 200));
      island.conquer(game.ref(77, 200));
      nation.buildUnit(UnitType.Port, game.ref(19, 200), {});
      const port = island.buildUnit(UnitType.Port, game.ref(77, 200), {});
      vi.spyOn(nation, "goldEarned").mockReturnValue(1_000_000_000n);
      nation.addGold(100_000_000n);
      const random = new PseudoRandom(seed);
      vi.spyOn(random, "chance").mockReturnValue(true);
      const warships = new NationWarshipBehavior(
        random,
        game,
        nation,
        new NationEmojiBehavior(random, game, nation),
      );
      for (let i = 0; i < 12; i++) {
        warships.maybeSpawnWarship();
        executeTicks(game, 2);
      }
      expect(nation.units(UnitType.Warship).length).toBeGreaterThan(1);
      // They leave the quay for their station.
      executeTicks(game, 200);
      if (portBlockader(game, port) !== null) closed.push(seed);
    }
    expect(closed).toEqual([]);
  },
);

test("only with half of its ports closed does it spend its savings on them", async () => {
  const { game, nation, navy, port, price, play } = await closedPort(
    Difficulty.Hard,
  );
  game.wars().hostile(navy, nation, game.ticks());
  // Two more ports, out of their reach.
  const others = [150, 170].map((dy) => {
    const y = 260 + dy;
    let x = game.x(port.tile());
    while (!game.isShore(game.ref(x, y)) || game.isWater(game.ref(x, y))) x++;
    nation.conquer(game.ref(x, y));
    return nation.buildUnit(UnitType.Port, game.ref(x, y), {});
  });
  const saved = price(3);
  nation.removeGold(nation.gold());
  nation.addGold(saved);
  expect(play(saved)).toBe(0);
  others[0].delete(false);
  expect(play(saved)).toBe(3);
});

test("a fleet that only lies off its port doesn't cost a nation its savings", async () => {
  const { nation, price, play } = await closedPort(Difficulty.Hard);
  const saved = price(3);
  nation.addGold(saved);
  expect(play(saved)).toBe(0);
  nation.addGold(price(3));
  expect(play(saved)).toBe(3);
});
