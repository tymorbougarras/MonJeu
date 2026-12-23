import {
  Difficulty,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { ConstructionExecution } from "@sovnation/engine/execution/ConstructionExecution";
import { NationStructureBehavior } from "@sovnation/engine/execution/nation/NationStructureBehavior";
import { UpgradeStructureExecution } from "@sovnation/engine/execution/UpgradeStructureExecution";
import type { Unit } from "@sovnation/engine/game/Game";
import { setup } from "./util/Setup";

/** A nation of the plains with that many cities, the capital being the second. */
async function start(cities: number, difficulty = Difficulty.Medium) {
  const game = await setup("big_plains", { difficulty }, [
    new PlayerInfo("nation", PlayerType.Nation, null, "nation_id"),
  ]);
  const nation = game.player("nation_id");
  for (let x = 1; x < 90; x++) {
    for (let y = 1; y < 90; y++) nation.conquer(game.ref(x, y));
  }
  nation.setSpawnTile(game.ref(32, 12));
  nation.removeGold(nation.gold());
  const towns: Unit[] = [];
  for (let i = 0; i < cities; i++) {
    const at = game.ref(10 + 20 * (i % 4), 10 + 20 * Math.floor(i / 4));
    towns.push(nation.buildUnit(UnitType.City, at, {}));
  }
  const behavior = new NationStructureBehavior(
    new PseudoRandom(7),
    game,
    nation,
  );
  // One level a purchase: with this much gold it would buy several.
  vi.spyOn(behavior as any, "upgradeAmount").mockReturnValue(1);
  const orders = vi.spyOn(game, "addExecution");
  /** Buys city levels, one after the other, and carries them out. */
  const buys = (times: number) => {
    for (let i = 0; i < times; i++) {
      nation.addGold(50_000_000n);
      behavior["maybeSpawnStructure"](UnitType.City);
      game.executeNextTick();
      game.executeNextTick();
    }
  };
  const built = () =>
    orders.mock.calls.filter(([e]) => e instanceof ConstructionExecution)
      .length;
  const raised = () =>
    orders.mock.calls.filter(([e]) => e instanceof UpgradeStructureExecution)
      .length;
  return { game, nation, towns, behavior, buys, built, raised };
}

describe("The capital of a great nation", () => {
  it("takes every city level bought, up to a metropolis", async () => {
    const { nation, towns, buys, built, raised } = await start(4);
    const before = nation.unitsOwned(UnitType.City);
    buys(5);
    expect(towns.map((t) => t.level())).toEqual([1, 6, 1, 1]);
    // As many levels, one a purchase, as if each had made a new city.
    expect(nation.unitsOwned(UnitType.City)).toBe(before + 5);
    expect([raised(), built()]).toEqual([5, 0]);
    // Then new cities again.
    buys(1);
    expect(towns[1].level()).toBe(6);
    expect(built()).toBe(1);
  });

  it("waits for a second city", async () => {
    const alone = await start(1);
    alone.buys(1);
    expect(alone.built()).toBe(1);
    expect(alone.towns[0].level()).toBe(1);

    const two = await start(2);
    two.buys(5);
    expect(two.towns.map((t) => t.level())).toEqual([1, 6]);
  });

  it("goes on once great, even when it is the last city left", async () => {
    const { towns, buys, built } = await start(2);
    buys(2);
    towns[0].delete();
    buys(1);
    expect(towns[1].level()).toBe(4);
    expect(built()).toBe(0);
  });

  it("is waited for while a strike has it switched off", async () => {
    const { towns, buys, built } = await start(4);
    buys(3);
    towns[1].disable(300);
    buys(1);
    expect(towns.map((t) => t.level())).toEqual([1, 4, 1, 1]);
    towns[1].disable(0);
    buys(1);
    expect(towns.map((t) => t.level())).toEqual([1, 5, 1, 1]);
    expect(built()).toBe(0);
  });

  it("goes to the next town when the first one is lost", async () => {
    const { towns, buys } = await start(5);
    buys(1);
    towns[1].delete();
    buys(1);
    expect(towns[0].level() + towns[2].level()).toBe(3);
  });
});

describe("A capital that is not safe", () => {
  /** An enemy standing at these tiles. */
  const enemyAt = (
    game: Awaited<ReturnType<typeof start>>["game"],
    ...tiles: [number, number][]
  ) => {
    const enemy = game.addPlayer(
      new PlayerInfo("enemy", PlayerType.Nation, null, "enemy_id"),
    );
    for (const [x, y] of tiles) enemy.conquer(game.ref(x, y));
    return enemy;
  };

  it("leaves its place to the next town when an enemy stands by it", async () => {
    const { game, towns, buys } = await start(4);
    enemyAt(game, [44, 24]);
    buys(1);
    expect(towns.map((t) => t.level())).toEqual([1, 1, 2, 1]);
  });

  it("is gone on with once it is great, unless the enemy is very near", async () => {
    const { game, towns, buys } = await start(4);
    buys(2);
    enemyAt(game, [44, 24]);
    buys(1);
    expect(towns.map((t) => t.level())).toEqual([1, 4, 1, 1]);
    game.player("enemy_id").conquer(game.ref(37, 17));
    buys(1);
    expect(towns.map((t) => t.level())).toEqual([1, 4, 2, 1]);
  });

  it("gets no more levels at any town once all are by a border", async () => {
    const { game, towns, buys, built } = await start(4);
    enemyAt(game, [20, 10], [40, 10], [60, 10], [80, 10]);
    buys(1);
    expect(towns.every((t) => t.level() === 1)).toBe(true);
    expect(built()).toBe(1);
  });

  it("is covered by a SAM launcher first once an enemy has a silo", async () => {
    const { game, nation, towns, behavior } = await start(4);
    const enemy = enemyAt(game, [150, 150], [151, 150]);
    enemy.buildUnit(UnitType.MissileSilo, game.ref(150, 150), {});
    vi.spyOn(nation, "goldEarned").mockReturnValue(30_000_000n);
    const goal = () => behavior["metropolisGoal"]()?.type;
    expect(goal()).toBe(UnitType.SAMLauncher);
    behavior["savings"].restore({
      ...behavior["savings"].state(),
      goalType: UnitType.SAMLauncher,
    });
    nation.addGold(5_000_000n);
    expect(behavior["buildMetropolis"]()).toBe(true);
    game.executeNextTick();
    game.executeNextTick();
    const [sam] = nation.units(UnitType.SAMLauncher);
    expect(
      game.euclideanDistSquared(sam.tile(), towns[1].tile()),
    ).toBeLessThanOrEqual(game.config().samRange(1) ** 2);
    expect(goal()).toBe(UnitType.City);
  });

  it("gets the next SAM launcher, whatever that one is bought for", async () => {
    // Also once it is a metropolis.
    for (const levels of [0, 1, 5]) {
      const { game, nation, towns, behavior } = await start(4);
      for (let i = 0; i < levels; i++) towns[1].increaseLevel();
      vi.spyOn(game.config(), "samRange").mockReturnValue(12);
      nation.addGold(50_000_000n);
      expect(behavior["maybeSpawnStructure"](UnitType.SAMLauncher)).toBe(true);
      game.executeNextTick();
      game.executeNextTick();
      const [sam] = nation.units(UnitType.SAMLauncher);
      expect(game.manhattanDist(sam.tile(), towns[1].tile())).toBeLessThan(18);
    }
  });
});

describe("What the greatest nations put aside for it", () => {
  const rich = async (cities: number, others = 0) => {
    const s = await start(cities);
    for (let i = 0; i < others; i++) {
      const p = s.game.addPlayer(
        new PlayerInfo(`big${i}`, PlayerType.Nation, null, `big${i}_id`),
      );
      p.conquer(s.game.ref(95, 10 * i + 5));
      vi.spyOn(p, "goldEarned").mockReturnValue(40_000_000n);
    }
    vi.spyOn(s.nation, "goldEarned").mockReturnValue(20_000_000n);
    // Long before the bombs, whose silo comes first.
    vi.spyOn(s.behavior as any, "nukesSoon").mockReturnValue(false);
    s.behavior.handleStructures();
    return s.behavior["savings"].goal();
  };

  it("saves up for its next level, among the richest nations only", async () => {
    expect(await rich(4)).toBe(UnitType.City);
    expect(await rich(4, 7)).toBe(UnitType.City);
    expect(await rich(4, 8)).toBeNull();
    // The ports and farms of the start come first.
    expect(await rich(3)).toBeNull();
  });

  it("leaves what it had set aside to the first silo when bombs come near", async () => {
    const { game, nation, behavior } = await start(4);
    const savings = behavior["savings"];
    const earned = vi.spyOn(nation, "goldEarned").mockReturnValue(20_000_000n);
    const metropolis = { type: UnitType.City, price: 2_000_000n, weight: 10 };
    savings.update(0n, false, metropolis);
    expect(savings.goal()).toBe(UnitType.City);
    nation.addGold(1_000_000n);
    earned.mockReturnValue(22_000_000n);
    savings.update(0n, false, metropolis);
    const aside = savings.nukeFund();
    expect(aside).toBeGreaterThan(400_000n);
    // Not before it needs the time left until silos open.
    const opens = vi.spyOn(game.config(), "endgameOpensAtSeconds");
    opens.mockReturnValue(game.elapsedGameSeconds() + 300);
    savings.update(0n, true, metropolis);
    expect(savings.goal()).toBe(UnitType.City);
    opens.mockReturnValue(game.elapsedGameSeconds() + 60);
    savings.update(0n, true, metropolis);
    expect(savings.goal()).toBe(UnitType.MissileSilo);
    expect(savings.nukeFund()).toBe(aside);
  });

  it("spends that gold on it, then thinks of something else", async () => {
    const { game, nation, towns, behavior } = await start(4);
    const savings = behavior["savings"];
    vi.spyOn(nation, "goldEarned").mockReturnValue(20_000_000n);
    behavior.handleStructures();
    const price = game.unitInfo(UnitType.City).cost(game, nation);
    nation.addGold(price);
    vi.mocked(nation.goldEarned).mockReturnValue(30_000_000n);
    savings.update(0n, false, { type: UnitType.City, price, weight: 1 });
    expect(savings.nukeFund()).toBe(price);
    // The rest of its spending leaves it alone.
    expect(savings.budget(UnitType.Port)).toBe(0n);
    behavior["maybeSpawnStructure"](UnitType.City);
    expect(savings.waitsFor(UnitType.City)).toBe(true);
    game.executeNextTick();
    game.executeNextTick();
    expect(towns[1].level()).toBe(2);
    expect(savings.waitsFor(UnitType.City)).toBe(false);
    expect(savings.goal()).toBeNull();
  });
});
