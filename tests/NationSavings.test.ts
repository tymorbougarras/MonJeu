import {
  Difficulty,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import * as NavalGoals from "@sovnation/engine/execution/nation/NationNavalGoals";
import {
  NationSavings,
  NationSavingsSchema,
  type SavingGoal,
} from "@sovnation/engine/execution/nation/NationSavings";
import { NationStructureBehavior } from "@sovnation/engine/execution/nation/NationStructureBehavior";
import { Game, Player } from "@sovnation/engine/game/Game";
import { setup } from "./util/Setup";

vi.mock("@sovnation/engine/execution/nation/NationNavalGoals", () => ({
  navalGoals: vi.fn(() => []),
}));

const carrier: SavingGoal = {
  type: UnitType.AircraftCarrier,
  price: 4_000_000n,
  weight: 1,
};
const submarine: SavingGoal = {
  type: UnitType.Submarine,
  price: 3_000_000n,
  weight: 1,
};

async function start(difficulty: Difficulty, goals: SavingGoal[]) {
  const game: Game = await setup("big_plains", { difficulty }, [
    new PlayerInfo("nation", PlayerType.Nation, null, "nation_id"),
    new PlayerInfo("enemy", PlayerType.Human, null, "enemy_id"),
  ]);
  const nation = game.player("nation_id");
  for (let x = 1; x < 60; x++) {
    for (let y = 1; y < 60; y++) nation.conquer(game.ref(x, y));
  }
  nation.addTroops(100_000);
  nation.removeGold(nation.gold());
  vi.mocked(NavalGoals.navalGoals).mockImplementation(() => [...goals]);
  const savings = new NationSavings(new PseudoRandom(3), game, nation);
  savings.update(0n, false);
  return { game, nation, savings };
}

/** Under attack by this many troops, whatever the field makes of it. */
function attacked(player: Player, troops: number) {
  vi.spyOn(player, "incomingAttacks").mockReturnValue(
    troops === 0 ? [] : ([{ troops: () => troops }] as never),
  );
}

describe("What nations save up for", () => {
  it.each([
    [Difficulty.Easy, 400_000n],
    [Difficulty.Medium, 400_000n],
    [Difficulty.Hard, 450_000n],
    [Difficulty.Impossible, 500_000n],
  ])(
    "%s sets %i of each million aside for its goal",
    async (difficulty, share) => {
      const { nation, savings } = await start(difficulty, [carrier]);
      expect(savings.goal()).toBe(UnitType.AircraftCarrier);
      nation.addGold(1_000_000n);
      savings.update(0n, false);
      expect(savings.nukeFund()).toBe(share);
      // The goal may take it all, the rest leaves the fund alone.
      expect(savings.budget(UnitType.AircraftCarrier)).toBe(1_000_000n);
      expect(savings.budget(UnitType.City)).toBe(1_000_000n - share);
    },
  );

  it("stops at the price, and thinks of the next goal once it is bought", async () => {
    const { game, nation, savings } = await start(Difficulty.Medium, [carrier]);
    nation.addGold(50_000_000n);
    savings.update(0n, false);
    expect(savings.nukeFund()).toBe(carrier.price);

    savings.spend(UnitType.City);
    expect(savings.waitsFor(UnitType.City)).toBe(false);
    savings.spend(UnitType.AircraftCarrier);
    expect(savings.waitsFor(UnitType.AircraftCarrier)).toBe(true);
    nation.buildUnit(UnitType.AircraftCarrier, game.ref(10, 10), {
      patrolTile: game.ref(10, 10),
    });
    expect(savings.waitsFor(UnitType.AircraftCarrier)).toBe(false);
    expect(savings.goal()).toBeNull();
    expect(savings.nukeFund()).toBe(0n);
  });

  // The ship ordered is paid for a tick or two later: a farm bought meanwhile
  // took its gold, the order fell through and the goal was forgotten.
  it("keeps the gold of what it ordered until it is paid for, and tries again if it never is", async () => {
    const { game, nation, savings } = await start(Difficulty.Medium, [carrier]);
    nation.addGold(50_000_000n);
    savings.update(0n, false);
    savings.spend(UnitType.AircraftCarrier);
    expect(savings.budget(UnitType.City)).toBe(46_000_000n);
    savings.update(0n, false);
    expect(savings.nukeFund()).toBe(carrier.price);
    const now = game.ticks();
    vi.spyOn(game, "ticks").mockReturnValue(now + 10);
    expect(savings.waitsFor(UnitType.AircraftCarrier)).toBe(false);
    expect(savings.goal()).toBe(UnitType.AircraftCarrier);
    expect(savings.nukeFund()).toBe(carrier.price);
  });

  it("has one goal at a time, and drops one it no longer wants", async () => {
    const goals = [carrier, submarine];
    const { game, nation, savings } = await start(Difficulty.Medium, goals);
    const first = savings.goal();
    for (let i = 0; i < 20; i++) savings.update(0n, false);
    expect(savings.goal()).toBe(first);

    const other = goals.find((g) => g.type !== first)!;
    vi.mocked(NavalGoals.navalGoals).mockImplementation(() => [other]);
    savings.update(0n, false);
    expect(savings.goal()).toBe(other.type);

    vi.mocked(NavalGoals.navalGoals).mockImplementation(() => []);
    nation.addGold(1_000_000n);
    savings.update(0n, false);
    expect(savings.goal()).toBeNull();
    expect(savings.nukeFund()).toBe(0n);
    expect(game.ticks()).toBeGreaterThanOrEqual(0);
  });

  it("thinks again after ten minutes, bombs included once the endgame is near", async () => {
    const { game, savings } = await start(Difficulty.Medium, [carrier]);
    const ticks = vi.spyOn(game, "ticks");
    const seen = new Set<UnitType | null>();
    for (let i = 1; i <= 30; i++) {
      ticks.mockReturnValue(i * 6000);
      savings.update(0n, true);
      seen.add(savings.goal());
      // Bombs hold back the rest of the spending, ships only their fund.
      expect(savings.maySaveForBombs()).toBe(
        savings.goal() === UnitType.AtomBomb,
      );
    }
    expect(seen).toEqual(
      new Set([UnitType.AtomBomb, UnitType.AircraftCarrier]),
    );
  });

  it("goes for bombs first until its first silo stands", async () => {
    const { game, nation, savings } = await start(Difficulty.Impossible, [
      { ...carrier, weight: 2 },
      { ...submarine, weight: 2 },
    ]);
    const ticks = vi.spyOn(game, "ticks");
    let now = 0;
    const bombs = () => {
      let n = 0;
      for (let i = 0; i < 100; i++) {
        ticks.mockReturnValue((now += 6000));
        savings.update(0n, true);
        if (savings.goal() === UnitType.AtomBomb) n++;
      }
      return n;
    };
    // 8 to 4 without a silo, then 2 to 4.
    expect(bombs()).toBeGreaterThan(50);
    nation.buildUnit(UnitType.MissileSilo, game.ref(20, 20), {});
    expect(bombs()).toBeLessThan(50);
  });

  it("never drops a goal a third of which is already paid for", async () => {
    const { game, nation, savings } = await start(Difficulty.Medium, [carrier]);
    const ticks = vi.spyOn(game, "ticks");
    nation.addGold(4_000_000n);
    savings.update(0n, false);
    expect(savings.nukeFund()).toBe(1_600_000n);
    for (let i = 1; i <= 30; i++) {
      ticks.mockReturnValue(i * 6000);
      savings.update(0n, true);
      expect(savings.goal()).toBe(UnitType.AircraftCarrier);
    }
  });

  it("thinks again about bombs sooner once it has a silo", async () => {
    const { game, nation, savings } = await start(Difficulty.Medium, [carrier]);
    const ticks = vi.spyOn(game, "ticks");
    const draw = (from: number) => {
      for (let i = 1; savings.goal() !== UnitType.AtomBomb; i++) {
        ticks.mockReturnValue(from + i * 6000);
        savings.update(0n, true);
      }
      return game.ticks();
    };
    const drawsAfter = (since: number, minutes: number) => {
      const random = vi.spyOn(savings["random"], "nextInt");
      ticks.mockReturnValue(since + minutes * 600);
      savings.update(0n, true);
      return random.mock.calls.length > 0;
    };
    const since = draw(0);
    expect(drawsAfter(since, 4)).toBe(false);
    nation.buildUnit(UnitType.MissileSilo, game.ref(10, 10), {});
    expect(drawsAfter(since, 4)).toBe(true);
  });

  it("puts a runaway leader first", async () => {
    const { nation, savings } = await start(Difficulty.Hard, [carrier]);
    nation.addGold(1_000_000n);
    savings.update(6_000_000n, true);
    expect(savings.goal()).toBe(UnitType.HydrogenBomb);
    expect(savings.nukeFund()).toBe(200_000n);
    expect(savings.budget(UnitType.AircraftCarrier)).toBe(800_000n);
  });

  it("spends everything under a heavy attack, and sets nothing more aside", async () => {
    const { nation, savings } = await start(Difficulty.Medium, [carrier]);
    nation.addGold(1_000_000n);
    savings.update(0n, false);
    attacked(nation, nation.troops() * 0.6);
    expect(savings.budget(UnitType.DefensePost)).toBe(1_000_000n);
    nation.addGold(1_000_000n);
    savings.update(0n, false);
    attacked(nation, 0);
    expect(savings.nukeFund()).toBe(400_000n);
  });

  it("no longer inflates prices for bombs while it saves for a ship", async () => {
    const { game, nation } = await start(Difficulty.Medium, []);
    for (let i = 0; i < 4; i++) {
      nation.buildUnit(UnitType.City, game.ref(10, 10 + 10 * i), {});
    }
    nation.addGold(10_000_000n);
    nation.removeGold(10_000_000n);
    const structures = new NationStructureBehavior(
      new PseudoRandom(7),
      game,
      nation,
    );
    const price = game.unitInfo(UnitType.City).cost(game, nation);
    expect(structures["getPerceivedCost"](UnitType.City)).toBeGreaterThan(
      price,
    );
    structures.savings.restore({
      goalType: UnitType.AircraftCarrier,
      goalSince: 0,
      fund: 0n,
      earned: null,
    });
    expect(structures["getPerceivedCost"](UnitType.City)).toBe(price);
  });

  it("is saved with the game", async () => {
    const { game, nation, savings } = await start(Difficulty.Medium, [carrier]);
    nation.addGold(1_000_000n);
    savings.update(0n, false);
    const state = NationSavingsSchema.parse(savings.state());
    const again = new NationSavings(new PseudoRandom(3), game, nation);
    again.restore(state);
    expect(again.state()).toEqual(savings.state());
    expect(again.nukeFund()).toBe(400_000n);
  });
});
