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
    [Difficulty.Hard, 500_000n],
    [Difficulty.Impossible, 600_000n],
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

  it("thinks again after ten minutes, bombs included once it has a silo", async () => {
    const { game, nation, savings } = await start(Difficulty.Medium, [carrier]);
    nation.buildUnit(UnitType.MissileSilo, game.ref(20, 20), {});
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

  // Redrawn after ten minutes, the gold set aside went to the next ship.
  it("goes on with a hydrogen bomb once well under way", async () => {
    const { game, nation, savings } = await start(Difficulty.Hard, [carrier]);
    nation.buildUnit(UnitType.MissileSilo, game.ref(20, 20), {});
    vi.spyOn(nation, "goldEarned").mockReturnValue(200_000_000n);
    nation.addGold(5_000_000n);
    const ticks = vi.spyOn(game, "ticks");
    /** What it saves for in the next hours, with this much aside for one. */
    const goals = (fund: bigint) => {
      savings.restore({
        goalType: UnitType.HydrogenBomb,
        goalSince: 0,
        fund,
        forLeader: false,
        earned: nation.goldEarned(),
      });
      const seen = new Set<UnitType | null>();
      for (let i = 1; i <= 30; i++) {
        ticks.mockReturnValue(i * 6000);
        savings.update(0n, true);
        seen.add(savings.goal());
      }
      return seen;
    };
    expect(goals(900_000n)).toContain(UnitType.AircraftCarrier);
    expect(goals(1_100_000n)).toEqual(new Set([UnitType.HydrogenBomb]));
    expect(savings.nukeFund()).toBe(1_100_000n);
    // All paid and still not launched: nothing is worth one.
    nation.addGold(1_000_000n);
    expect(goals(6_000_000n)).toContain(UnitType.AircraftCarrier);
  });

  it("saves for its first SAM launcher once an enemy can send bombs, and only the first", async () => {
    const { game, nation, savings } = await start(Difficulty.Medium, [carrier]);
    for (let i = 0; i < 5; i++) {
      nation.buildUnit(UnitType.City, game.ref(10, 5 + 11 * i), {});
    }
    nation.buildUnit(UnitType.MissileSilo, game.ref(30, 20), {});
    vi.spyOn(nation, "goldEarned").mockReturnValue(20_000_000n);
    const ticks = vi.spyOn(game, "ticks");
    let now = 0;
    const seen = () => {
      const goals = new Set<UnitType | null>();
      for (let i = 0; i < 30; i++) {
        ticks.mockReturnValue((now += 6000));
        savings.update(0n, true);
        goals.add(savings.goal());
      }
      return goals;
    };
    // Its own silo threatens nobody at home.
    expect(seen()).not.toContain(UnitType.SAMLauncher);

    const enemy = game.player("enemy_id");
    enemy.conquer(game.ref(80, 80));
    enemy.buildUnit(UnitType.MissileSilo, game.ref(80, 80), {});
    expect(seen()).toContain(UnitType.SAMLauncher);

    nation.buildUnit(UnitType.SAMLauncher, game.ref(40, 40), {});
    expect(seen()).not.toContain(UnitType.SAMLauncher);
  });

  it("shields itself before its first silo when that is cheap for it", async () => {
    const { game, nation, savings } = await start(Difficulty.Hard, [carrier]);
    for (let i = 0; i < 4; i++) {
      nation.buildUnit(UnitType.City, game.ref(10, 5 + 11 * i), {});
    }
    const enemy = game.player("enemy_id");
    enemy.conquer(game.ref(80, 80));
    enemy.buildUnit(UnitType.MissileSilo, game.ref(80, 80), {});
    vi.spyOn(nation, "goldEarned").mockReturnValue(20_000_000n);
    savings.update(0n, true);
    expect(savings.goal()).toBe(UnitType.SAMLauncher);
    expect(savings.maySaveForBombs()).toBe(false);
    nation.buildUnit(UnitType.SAMLauncher, game.ref(40, 40), {});
    savings.update(0n, true);
    expect(savings.goal()).toBe(UnitType.MissileSilo);
  });

  it("saves for its first silo before any ship, once the endgame is near", async () => {
    const { game, nation, savings } = await start(Difficulty.Impossible, [
      carrier,
    ]);
    const silo = game.unitInfo(UnitType.MissileSilo).cost(game, nation);
    for (let i = 0; i < 3; i++) {
      nation.buildUnit(UnitType.City, game.ref(10, 10 + 15 * i), {});
    }
    const earned = vi.spyOn(nation, "goldEarned").mockReturnValue(0n);
    nation.addGold(10_000_000n);
    savings.update(0n, true);
    // Out of its reach: it goes on with its carrier.
    expect(savings.goal()).toBe(UnitType.AircraftCarrier);

    earned.mockReturnValue(1_000_000n);
    savings.update(0n, false);
    expect(savings.goal()).toBe(UnitType.AircraftCarrier);
    savings.update(0n, true);
    expect(savings.goal()).toBe(UnitType.MissileSilo);
    expect(savings.maySaveForBombs()).toBe(true);
    earned.mockReturnValue(20_000_000n);
    savings.update(0n, true);
    // Warships and farms leave the silo's gold alone, the silo may take it all.
    expect(savings.nukeFund()).toBe(silo);
    expect(savings.budget(UnitType.Warship)).toBe(10_000_000n - silo);
    expect(savings.budget(UnitType.MissileSilo)).toBe(10_000_000n);

    nation.buildUnit(UnitType.MissileSilo, game.ref(40, 40), {});
    savings.update(0n, true);
    expect(savings.goal()).not.toBe(UnitType.MissileSilo);
  });

  it("sets a bomb's price aside, for any target", async () => {
    const { game, nation, savings } = await start(Difficulty.Impossible, [
      { ...carrier, weight: 0 },
    ]);
    nation.buildUnit(UnitType.MissileSilo, game.ref(20, 20), {});
    vi.mocked(NavalGoals.navalGoals).mockImplementation(() => [
      { ...submarine, weight: 0 },
    ]);
    nation.addGold(10_000_000n);
    savings.update(0n, true);
    expect(savings.goal()).toBe(UnitType.AtomBomb);
    expect(savings.nukeFund()).toBe(
      game.unitInfo(UnitType.AtomBomb).cost(game, nation),
    );
    expect(savings.keptFromBombs(UnitType.AtomBomb)).toBe(0n);
    // A bomb for the leader leaves the others none of its fund.
    savings.update(8_000_000n, true);
    for (const bomb of [UnitType.AtomBomb, UnitType.HydrogenBomb] as const) {
      expect(savings.keptFromBombs(bomb)).toBe(savings.nukeFund());
      expect(savings.savesForBomb(bomb)).toBe(false);
    }
  });

  it.each([
    Difficulty.Easy,
    Difficulty.Medium,
    Difficulty.Hard,
    Difficulty.Impossible,
  ])("%s: a rich nation saves up for a hydrogen bomb", async (difficulty) => {
    const { game, nation, savings } = await start(difficulty, [
      { ...carrier, weight: 0 },
    ]);
    const price = game.unitInfo(UnitType.HydrogenBomb).cost(game, nation);
    const ticks = vi.spyOn(game, "ticks");
    const earned = vi.spyOn(nation, "goldEarned").mockReturnValue(0n);
    let now = 0;
    let rate = 900_000n;
    const seen = () => {
      const goals = new Set<UnitType | null>();
      for (let i = 0; i < 30; i++) {
        ticks.mockReturnValue((now += 6000));
        // Income is about twice the average so far.
        earned.mockReturnValue((rate * BigInt(now)) / 1200n);
        savings.update(0n, true);
        goals.add(savings.goal());
        if (savings.goal() === UnitType.HydrogenBomb) break;
      }
      return goals;
    };
    // An income that takes too long, then no silo to launch one from.
    const buildSilo = () =>
      nation.buildUnit(UnitType.MissileSilo, game.ref(20, 20), {});
    const silo = buildSilo();
    expect(seen()).not.toContain(UnitType.HydrogenBomb);
    rate = 1_100_000n;
    silo.delete();
    expect(seen()).not.toContain(UnitType.HydrogenBomb);
    buildSilo();
    expect(seen()).toContain(UnitType.HydrogenBomb);

    // Its fund is for that bomb alone, atom bombs and ships leave it be.
    nation.addGold(price * 2n);
    earned.mockReturnValue(nation.goldEarned() + price * 1000n);
    savings.update(0n, true);
    expect(savings.goal()).toBe(UnitType.HydrogenBomb);
    expect(savings.nukeFund()).toBe(price);
    expect(savings.savesForBomb(UnitType.HydrogenBomb)).toBe(true);
    expect(savings.keptFromBombs(UnitType.HydrogenBomb)).toBe(0n);
    expect(savings.keptFromBombs(UnitType.AtomBomb)).toBe(price);

    // At a leader, atom bombs leave the fund alone only if a hydrogen bomb is near.
    savings.update(price, true);
    expect(savings.keptFromBombs(UnitType.HydrogenBomb, true)).toBe(0n);
    expect(savings.keptFromBombs(UnitType.AtomBomb, true)).toBe(price);
    ticks.mockReturnValue(now * 100_000);
    expect(savings.keptFromBombs(UnitType.AtomBomb, true)).toBe(0n);
    expect(savings.keptFromBombs(UnitType.AtomBomb)).toBe(price);
    ticks.mockReturnValue(now);
    savings.update(0n, true);

    // Saved with the game, then launched: on to the next goal.
    const again = new NationSavings(new PseudoRandom(3), game, nation);
    again.restore(NationSavingsSchema.parse(savings.state()));
    expect(again.savesForBomb(UnitType.HydrogenBomb)).toBe(true);
    savings.spend(UnitType.HydrogenBomb);
    nation.buildUnit(UnitType.HydrogenBomb, game.ref(20, 20), {
      targetTile: game.ref(80, 80),
      trajectory: [],
    });
    expect(savings.waitsFor(UnitType.HydrogenBomb)).toBe(false);
    expect(savings.goal()).toBe(null);
    expect(savings.nukeFund()).toBe(0n);
  });

  it("never drops a ship a third of which is already paid for, even for its first silo", async () => {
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

  it("saves up for bombs three minutes at a time", async () => {
    const { game, nation, savings } = await start(Difficulty.Medium, [carrier]);
    nation.buildUnit(UnitType.MissileSilo, game.ref(10, 10), {});
    const ticks = vi.spyOn(game, "ticks");
    const draw = vi.spyOn(savings["random"], "nextInt");
    let since = 0;
    for (let i = 1; i <= 50 && savings.goal() !== UnitType.AtomBomb; i++) {
      since = i * 6000;
      ticks.mockReturnValue(since);
      savings.update(0n, true);
    }
    expect(savings.goal()).toBe(UnitType.AtomBomb);
    draw.mockClear();
    ticks.mockReturnValue(since + 2 * 600);
    savings.update(0n, true);
    expect(draw).not.toHaveBeenCalled();
    ticks.mockReturnValue(since + 3 * 600);
    savings.update(0n, true);
    expect(draw).toHaveBeenCalled();
  });

  it("puts a runaway leader first", async () => {
    const { nation, savings } = await start(Difficulty.Hard, [carrier]);
    nation.addGold(1_000_000n);
    savings.update(6_000_000n, true);
    expect(savings.goal()).toBe(UnitType.HydrogenBomb);
    expect(savings.nukeFund()).toBe(200_000n);
    expect(savings.budget(UnitType.AircraftCarrier)).toBe(800_000n);
  });

  // At a few hundred thousand a minute, the leader's 6M took the whole game.
  it.each([
    [Difficulty.Medium, 1_400_000n, false],
    [Difficulty.Medium, 1_600_000n, true],
    [Difficulty.Hard, 400_000n, false],
    [Difficulty.Impossible, 400_000n, false],
    [Difficulty.Impossible, 1_600_000n, true],
  ])(
    "%s, earning %i a minute, saves for a hydrogen bomb at the leader and nothing else: %s",
    async (difficulty, rate, hydrogen) => {
      const { game, nation, savings } = await start(difficulty, [carrier]);
      // The one it saves for on its own account, for anyone.
      vi.spyOn(
        savings as unknown as { hydrogenBomb: () => null },
        "hydrogenBomb",
      ).mockReturnValue(null);
      nation.buildUnit(UnitType.MissileSilo, game.ref(20, 20), {});
      const ticks = vi.spyOn(game, "ticks");
      const earned = vi.spyOn(nation, "goldEarned");
      const seen = new Set<UnitType | null>();
      for (let now = 6000; now <= 30 * 6000; now += 6000) {
        ticks.mockReturnValue(now);
        earned.mockReturnValue((rate * BigInt(now)) / 1200n);
        savings.update(6_000_000n, true);
        seen.add(savings.goal());
      }
      expect(seen).toEqual(
        new Set(
          hydrogen
            ? [UnitType.HydrogenBomb]
            : [UnitType.AtomBomb, UnitType.AircraftCarrier],
        ),
      );
      // Atom bombs at the leader have the fund to themselves meanwhile.
      if (savings.goal() !== UnitType.AtomBomb) return;
      expect(savings.keptFromBombs(UnitType.AtomBomb, true)).toBe(0n);
    },
  );

  it("saves for atom bombs at the leader even when it wants nothing else", async () => {
    const { game, nation, savings } = await start(Difficulty.Medium, []);
    nation.buildUnit(UnitType.MissileSilo, game.ref(20, 20), {});
    savings.update(0n, true);
    expect(savings.goal()).toBeNull();
    savings.update(6_000_000n, true);
    expect(savings.goal()).toBe(UnitType.AtomBomb);
  });

  it.each([UnitType.AircraftCarrier, UnitType.SAMLauncher] as const)(
    "a runaway leader doesn't make it drop a %s it has begun to pay for",
    async (goalType) => {
      const { game, nation, savings } = await start(Difficulty.Hard, [carrier]);
      for (let i = 0; i < 5; i++) {
        nation.buildUnit(UnitType.City, game.ref(10, 5 + 11 * i), {});
      }
      nation.buildUnit(UnitType.MissileSilo, game.ref(30, 20), {});
      const enemy = game.player("enemy_id");
      enemy.conquer(game.ref(80, 80));
      enemy.buildUnit(UnitType.MissileSilo, game.ref(80, 80), {});
      nation.addGold(20_000_000n);
      const price = game.unitInfo(goalType).cost(game, nation);
      const goalAfter = (fund: bigint) => {
        savings.restore({ goalType, goalSince: 0, fund, earned: null });
        savings.update(6_000_000n, true);
        return savings.goal();
      };
      expect(goalAfter(price / 7n)).toBe(UnitType.HydrogenBomb);
      expect(goalAfter(price / 5n)).toBe(goalType);
    },
  );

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

describe("Saving up for a MIRV", () => {
  afterEach(() => void vi.restoreAllMocks());

  /** A nation with a silo, late in the game, earning `income` a minute, beside a rival its size. */
  async function late(difficulty: Difficulty, income: bigint) {
    const setup = await start(difficulty, []);
    const { game, nation } = setup;
    const rival = game.addPlayer(
      new PlayerInfo("rival", PlayerType.Nation, null, "rival_id"),
    );
    for (let x = 60; x < 110; x++) {
      for (let y = 1; y < 60; y++) rival.conquer(game.ref(x, y));
    }
    nation.buildUnit(UnitType.MissileSilo, game.ref(10, 10), {});
    nation.buildUnit(UnitType.SAMLauncher, game.ref(20, 10), {});
    vi.spyOn(game, "ticks").mockReturnValue(40 * 600);
    vi.spyOn(nation, "goldEarned").mockReturnValue(income * 20n);
    vi.spyOn(game.config(), "nukeMagnitudes").mockReturnValue({
      inner: 10,
      outer: 12,
    });
    /** What each of many nations in its shoes would save for. */
    const goals = () => {
      const seen = new Set<UnitType | null>();
      for (let seed = 1; seed <= 60; seed++) {
        const savings = new NationSavings(new PseudoRandom(seed), game, nation);
        savings.update(0n, true);
        seen.add(savings.goal());
      }
      return seen;
    };
    return { ...setup, rival, goals };
  }

  const all = [
    Difficulty.Easy,
    Difficulty.Medium,
    Difficulty.Hard,
    Difficulty.Impossible,
  ];

  it.each(all)("%s: only the few that earn enough do", async (difficulty) => {
    const { game, nation, goals } = await late(difficulty, 2_500_000n);
    expect(goals()).toContain(UnitType.MIRV);
    vi.mocked(nation.goldEarned).mockReturnValue(1_000_000n * 20n);
    expect(goals()).not.toContain(UnitType.MIRV);
    // Each one launched raises the price: 45M is out of reach
    vi.mocked(nation.goldEarned).mockReturnValue(2_500_000n * 20n);
    vi.spyOn(game, "mirvsLaunched").mockReturnValue(3);
    expect(goals()).not.toContain(UnitType.MIRV);
  });

  it.each([
    [Difficulty.Easy, 600_000n],
    [Difficulty.Medium, 600_000n],
    [Difficulty.Hard, 700_000n],
    [Difficulty.Impossible, 750_000n],
  ])("%s sets %i of each million aside for it", async (difficulty, share) => {
    const { game, nation } = await late(difficulty, 2_500_000n);
    const savings = new NationSavings(new PseudoRandom(1), game, nation);
    const earned = nation.goldEarned();
    savings.restore({
      goalType: UnitType.MIRV,
      goalSince: game.ticks(),
      fund: 3_000_000n,
      forLeader: false,
      earned,
    });
    nation.addGold(20_000_000n);
    vi.mocked(nation.goldEarned).mockReturnValue(earned + 1_000_000n);
    savings.update(0n, true);
    expect(savings.goal()).toBe(UnitType.MIRV);
    expect(savings.nukeFund()).toBe(3_000_000n + share);
  });

  it("not without someone to launch it at", async () => {
    const { nation, rival, goals } = await late(Difficulty.Medium, 2_500_000n);
    vi.spyOn(nation, "isFriendly").mockImplementation((p) => p === rival);
    expect(goals()).not.toContain(UnitType.MIRV);
  });

  it("goes by its last look at who it could hit for fifteen seconds, saved games too", async () => {
    const { game, nation, rival } = await late(Difficulty.Medium, 2_500_000n);
    const savings = new NationSavings(new PseudoRandom(1), game, nation);
    expect(savings["seesMirvTarget"]()).toBe(true);
    vi.spyOn(nation, "isFriendly").mockImplementation((p) => p === rival);
    vi.mocked(game.ticks).mockReturnValue(40 * 600 + 149);
    const restored = new NationSavings(new PseudoRandom(1), game, nation);
    restored.restore(NationSavingsSchema.parse(savings.state()));
    for (const s of [savings, restored]) {
      expect(s["seesMirvTarget"]()).toBe(true);
    }
    vi.mocked(game.ticks).mockReturnValue(40 * 600 + 150);
    for (const s of [savings, restored]) {
      expect(s["seesMirvTarget"]()).toBe(false);
    }
  });

  it("goes on with it once well under way, even past a runaway leader", async () => {
    const { nation, game } = await late(Difficulty.Medium, 2_500_000n);
    const savings = new NationSavings(new PseudoRandom(1), game, nation);
    const saved = (fund: bigint) => {
      savings.restore({
        goalType: UnitType.MIRV,
        goalSince: 0,
        fund,
        forLeader: false,
        earned: null,
        ordered: null,
      });
      nation.addGold(20_000_000n);
      savings.update(6_000_000n, true);
      return savings.goal();
    };
    expect(saved(1_000_000n)).toBe(UnitType.HydrogenBomb);
    expect(saved(3_000_000n)).toBe(UnitType.MIRV);
    expect(savings.keptFromBombs(UnitType.AtomBomb, true)).toBe(3_000_000n);
    savings.spend(UnitType.MIRV);
    nation.buildUnit(UnitType.MIRV, game.ref(10, 10), {
      targetTile: game.ref(80, 30),
    });
    expect(savings.waitsFor(UnitType.MIRV)).toBe(false);
    expect(savings.goal()).toBeNull();
  });

  /** A great nation of Hard with 9M of its 10M set aside for a MIRV. */
  async function wellUnderWay() {
    const setup = await late(Difficulty.Hard, 2_500_000n);
    const { game, nation } = setup;
    const structures = new NationStructureBehavior(
      new PseudoRandom(1),
      game,
      nation,
    );
    const { savings } = structures;
    savings.restore({
      goalType: UnitType.MIRV,
      goalSince: 0,
      fund: 9_000_000n,
      forLeader: false,
      earned: nation.goldEarned(),
    });
    nation.addGold(10_000_000n);
    /** What it saves for this long after. */
    const after = (minutes: number) => {
      vi.mocked(game.ticks).mockReturnValue((40 + minutes) * 600);
      savings.update(0n, true);
      return savings.goal();
    };
    return { ...setup, structures, savings, after };
  }

  it("goes on with it for ten minutes with nobody in sight, no longer", async () => {
    const { nation, rival, savings, after } = await wellUnderWay();
    expect(after(0)).toBe(UnitType.MIRV);
    vi.spyOn(nation, "isFriendly").mockImplementation((p) => p === rival);
    expect(after(9)).toBe(UnitType.MIRV);
    expect(savings.nukeFund()).toBe(9_000_000n);
    expect(after(10)).not.toBe(UnitType.MIRV);
  });

  // The next goal was a silo, and all beyond its price went to anything.
  it("pays for another silo out of it when it loses its last one", async () => {
    const { game, nation, structures, savings, after } = await wellUnderWay();
    for (let i = 0; i < 5; i++) {
      nation.buildUnit(UnitType.City, game.ref(30, 5 + 11 * i), {});
    }
    nation.addGold(10_000_000n - nation.gold());
    expect(after(0)).toBe(UnitType.MIRV);
    nation.units(UnitType.MissileSilo).forEach((silo) => silo.delete());
    expect(after(1)).toBe(UnitType.MIRV);
    expect(savings.budget(UnitType.City)).toBe(1_000_000n);
    expect(savings.budget(UnitType.MissileSilo)).toBe(10_000_000n);
    expect(structures["maybeSpawnStructure"](UnitType.MissileSilo)).toBe(true);
    for (let i = 0; i < 5; i++) game.executeNextTick();
    expect(nation.unitsOwned(UnitType.MissileSilo)).toBe(1);
    expect(savings.budget(UnitType.MissileSilo)).toBeLessThan(1_000_000n);
    expect(after(12)).toBe(UnitType.MIRV);
  });
});
