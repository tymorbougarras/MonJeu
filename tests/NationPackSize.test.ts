import {
  Difficulty,
  PlayerInfo,
  PlayerType,
} from "@sovnation/engine-api/game/GameTypes";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import { NationAttackBehavior } from "@sovnation/engine/execution/nation/NationAttackBehavior";
import { NationEmojiBehavior } from "@sovnation/engine/execution/nation/NationEmojiBehavior";
import { NationStance } from "@sovnation/engine/execution/nation/NationStance";
import { NationWarshipBehavior } from "@sovnation/engine/execution/nation/NationWarshipBehavior";
import { Game, Player } from "@sovnation/engine/game/Game";
import { setup } from "./util/Setup";

/**
 * The nations do not all fall on the same player at once: one war at a time
 * against a player on Easy and Medium, two on Hard, three on Impossible
 * (NationStance dials). A human with a column of land down the middle, and
 * four nations beside it.
 */
describe("nations attacking the same player", () => {
  // The grace period a person gets at the start has its own tests
  beforeEach(() => {
    vi.spyOn(NationStance.prototype, "inGrace").mockReturnValue(false);
  });

  let game: Game;
  let human: Player;
  let nations: Player[];

  async function start(difficulty: Difficulty) {
    game = await setup("big_plains", { difficulty }, [
      new PlayerInfo("human", PlayerType.Human, null, "human"),
      ...["a", "b", "c", "d"].map(
        (id) => new PlayerInfo(id, PlayerType.Nation, null, id),
      ),
    ]);
    human = game.player("human");
    nations = ["a", "b", "c", "d"].map((id) => game.player(id));
    // The human holds x ∈ [90,110); each nation a block on one of its sides.
    for (let y = 20; y < 180; y++) {
      for (let x = 90; x < 110; x++) human.conquer(game.ref(x, y));
    }
    nations.forEach((nation, i) => {
      const x0 = i % 2 === 0 ? 70 : 110;
      const y0 = i < 2 ? 20 : 100;
      for (let y = y0; y < y0 + 80; y++) {
        for (let x = x0; x < x0 + 20; x++) nation.conquer(game.ref(x, y));
      }
      nation.addTroops(100_000);
    });
    human.addTroops(100_000);
    while (game.inSpawnPhase() || game.isSpawnImmunityActive()) {
      game.executeNextTick();
    }
  }

  function behaviorOf(nation: Player): NationAttackBehavior {
    const random = new PseudoRandom(7);
    const emoji = new NationEmojiBehavior(random, game, nation);
    return new NationAttackBehavior(
      random,
      game,
      nation,
      0.5,
      0.5,
      0.2,
      new NationStance(random, game, nation),
      emoji,
      new NationWarshipBehavior(random, game, nation, emoji),
    );
  }

  /** `count` of the first nations open an attack on the human. */
  function attackHuman(count: number) {
    for (const nation of nations.slice(0, count)) {
      game.addExecution(new AttackExecution(20_000, nation, human.id()));
    }
    game.executeNextTick();
    game.executeNextTick();
    expect(human.incomingAttacks()).toHaveLength(count);
  }

  /** Whether the nation agrees to attack at least once in a few tries. */
  function everAgrees(behavior: NationAttackBehavior): boolean {
    for (let i = 0; i < 40; i++) {
      if (behavior.shouldAttack(human)) return true;
    }
    return false;
  }

  test.each([Difficulty.Easy, Difficulty.Medium])(
    "%s: one war against the player at a time",
    async (difficulty) => {
      await start(difficulty);
      const last = behaviorOf(nations[3]);
      expect(everAgrees(last)).toBe(true);
      attackHuman(1);
      expect(everAgrees(last)).toBe(false);
    },
  );

  test("Hard: two wars against the player at a time", async () => {
    await start(Difficulty.Hard);
    attackHuman(1);
    expect(everAgrees(behaviorOf(nations[3]))).toBe(true);
    attackHuman(2);
    expect(everAgrees(behaviorOf(nations[3]))).toBe(false);
  });

  test("Impossible: three wars against the player at a time", async () => {
    await start(Difficulty.Impossible);
    attackHuman(2);
    expect(everAgrees(behaviorOf(nations[3]))).toBe(true);
    attackHuman(3);
    expect(everAgrees(behaviorOf(nations[3]))).toBe(false);
  });

  test("one more nation against the conqueror everyone fears", async () => {
    await start(Difficulty.Hard);
    attackHuman(2);
    const fear = vi.spyOn(NationStance.prototype, "fear").mockReturnValue(1);
    expect(everAgrees(behaviorOf(nations[3]))).toBe(true);
    fear.mockRestore();
  });

  test("a nation the player attacks always answers", async () => {
    await start(Difficulty.Easy);
    attackHuman(1);
    const last = behaviorOf(nations[3]);
    expect(everAgrees(last)).toBe(false);
    game.addExecution(new AttackExecution(20_000, human, nations[3].id()));
    game.executeNextTick();
    game.executeNextTick();
    expect(everAgrees(last)).toBe(true);
  });

  test("tribes and other nations are never spared by it", async () => {
    await start(Difficulty.Easy);
    attackHuman(1);
    expect(behaviorOf(nations[3]).shouldAttack(nations[2])).toBe(true);
    expect(behaviorOf(nations[3]).shouldAttack(game.terraNullius())).toBe(true);
  });
});
