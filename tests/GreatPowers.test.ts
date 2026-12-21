import {
  Cell,
  Difficulty,
  Nation,
  PlayerInfo,
  PlayerType,
} from "@sovnation/engine-api/game/GameTypes";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import {
  greatPowers,
  isGreatPower,
} from "@sovnation/engine/execution/nation/GreatPowers";
import { isPrey } from "@sovnation/engine/execution/nation/NationStance";
import { Game } from "@sovnation/engine/game/Game";
import { describe, expect, it, vi } from "vitest";
import manifest from "../resources/maps/world4000/manifest.json";
import { playerInfo, setup } from "./util/Setup";
import { TestConfig } from "./util/TestConfig";

/** The Earth's nations (their flags are what matters here) on a small map. */
async function world(difficulty: Difficulty, count = 200): Promise<Game> {
  const nations = manifest.nations
    .slice(0, count)
    .map(
      (n, i) =>
        new Nation(
          new Cell(1, 1),
          new PlayerInfo(
            n.name,
            PlayerType.Nation,
            null,
            `nation${i}`,
            false,
            null,
            [],
            null,
            n.flag,
          ),
        ),
    );
  return setup(
    "big_plains",
    { difficulty },
    [],
    undefined,
    TestConfig,
    true,
    nations,
  );
}

describe("Great powers", () => {
  it.each([
    [Difficulty.Easy, 3],
    [Difficulty.Medium, 4],
    [Difficulty.Hard, 5],
  ])("on %s, %i nations of different regions are drawn", async (d, count) => {
    const powers = greatPowers(await world(d));
    expect(powers.size).toBe(count);
  });

  it("two clients of the same game draw the same", async () => {
    const [a, b] = [
      await world(Difficulty.Medium),
      await world(Difficulty.Medium),
    ];
    expect([...greatPowers(a)]).toEqual([...greatPowers(b)]);
  });

  it("a map with few nations has none", async () => {
    expect(greatPowers(await world(Difficulty.Medium, 20)).size).toBe(0);
  });

  it("a person is never one", async () => {
    const game = await setup("big_plains", {}, [
      playerInfo("me", PlayerType.Human),
    ]);
    expect(isGreatPower(game, game.player("me"))).toBe(false);
  });
});

describe("Prey: a person who sits on their land", () => {
  async function sitting(minutes: number) {
    const game = await setup("big_plains", {}, [
      playerInfo("me", PlayerType.Human),
      playerInfo("other", PlayerType.Nation),
    ]);
    const [me, other] = [game.player("me"), game.player("other")];
    for (let x = 0; x < 20; x++) {
      for (let y = 0; y < 20; y++) {
        me.conquer(game.ref(x, y));
        other.conquer(game.ref(x + 20, y));
      }
    }
    vi.spyOn(game, "elapsedGameSeconds").mockReturnValue(minutes * 60);
    // The land just handed over is no conquest
    vi.spyOn(game.conquests(), "recentSeized").mockReturnValue(0);
    return { game, me, other };
  }

  it("is left alone for ten minutes, then is prey", async () => {
    const early = await sitting(9);
    expect(isPrey(early.game, early.me)).toBe(false);
    const late = await sitting(11);
    expect(isPrey(late.game, late.me)).toBe(true);
  });

  it("is no prey once they take land or attack", async () => {
    const { game, me, other } = await sitting(11);
    vi.spyOn(game.conquests(), "recentSeized").mockReturnValue(100);
    expect(isPrey(game, me)).toBe(false);
    vi.spyOn(game.conquests(), "recentSeized").mockReturnValue(0);
    me.addTroops(100_000);
    game.addExecution(new AttackExecution(50_000, me, other.id()));
    game.executeNextTick();
    game.executeNextTick();
    expect(me.outgoingAttacks().length).toBeGreaterThan(0);
    expect(isPrey(game, me)).toBe(false);
  });

  it("a nation never is", async () => {
    const { game, other } = await sitting(11);
    expect(isPrey(game, other)).toBe(false);
  });
});
