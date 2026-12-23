import {
  Difficulty,
  GameMode,
  PlayerInfo,
  PlayerType,
} from "@sovnation/engine-api/game/GameTypes";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import { NationAttackBehavior } from "@sovnation/engine/execution/nation/NationAttackBehavior";
import { NationEmojiBehavior } from "@sovnation/engine/execution/nation/NationEmojiBehavior";
import { NationStance } from "@sovnation/engine/execution/nation/NationStance";
import { findRunawayLeader } from "@sovnation/engine/execution/nation/NationUtils";
import { NationWarshipBehavior } from "@sovnation/engine/execution/nation/NationWarshipBehavior";
import { Game, Player } from "@sovnation/engine/game/Game";
import { setup } from "./util/Setup";

// These nations look past the grace period a person gets at the start of a
// game (NationStance.inGrace): the tests are about what comes after.
beforeEach(() => {
  vi.spyOn(NationStance.prototype, "inGrace").mockReturnValue(false);
});

/**
 * Full-height stripes, left to right: helper | leader | nation | runnerUp.
 * The nation borders the leader and the runner-up; the helper only borders
 * the leader. No unowned land, so nothing pre-empts the attack logic.
 * The game clock reads `minutes` past the spawn phase.
 */
async function setupStripes(
  difficulty: Difficulty,
  widths: [number, number, number, number] = [10, 140, 20, 30],
  gameMode: GameMode = GameMode.FFA,
  minutes = 8,
) {
  const game = await setup(
    "big_plains",
    { difficulty, gameMode, playerTeams: 2 },
    [
      new PlayerInfo("helper", PlayerType.Human, null, "helper_id"),
      new PlayerInfo("leader", PlayerType.Human, null, "leader_id"),
      new PlayerInfo("nation", PlayerType.Nation, null, "nation_id"),
      new PlayerInfo("runnerUp", PlayerType.Human, null, "runner_up_id"),
    ],
  );
  const players = ["helper_id", "leader_id", "nation_id", "runner_up_id"].map(
    (id) => game.player(id),
  );
  const [helper, leader, nation, runnerUp] = players;

  for (let x = 0; x < game.map().width(); x++) {
    let stripe = 0;
    let edge = widths[0];
    while (x >= edge && stripe < widths.length - 1) edge += widths[++stripe];
    for (let y = 0; y < game.map().height(); y++) {
      const tile = game.ref(x, y);
      if (game.map().isLand(tile)) players[stripe].conquer(tile);
    }
  }

  vi.spyOn(game, "ticks").mockReturnValue(
    game.config().numSpawnPhaseTurns() + minutes * 600,
  );

  const emojiBehavior = new NationEmojiBehavior(
    new PseudoRandom(42),
    game,
    nation,
  );
  // The temperament that stands up to a conqueror
  const allianceBehavior = new NationStance(
    new PseudoRandom(42),
    game,
    nation,
    "guardian",
  );
  const attackBehavior = new NationAttackBehavior(
    new PseudoRandom(42),
    game,
    nation,
    0.5, // triggerRatio
    0.3, // reserveRatio
    0.2, // expandRatio
    allianceBehavior,
    emojiBehavior,
    new NationWarshipBehavior(
      new PseudoRandom(42),
      game,
      nation,
      emojiBehavior,
    ),
  );

  return {
    game,
    helper,
    leader,
    nation,
    runnerUp,
    allianceBehavior,
    attackBehavior,
  };
}

describe("findRunawayLeader", () => {
  // The field is everyone but the leader: helper, nation and runner-up
  it.each([
    [Difficulty.Easy, false],
    [Difficulty.Medium, true],
    [Difficulty.Hard, true],
    [Difficulty.Impossible, true],
  ])(
    "%s: spots a leader with 7x the field's median land: %s",
    async (difficulty, expected) => {
      const { game, leader } = await setupStripes(difficulty);
      expect(findRunawayLeader(game) === leader).toBe(expected);
    },
  );

  it.each([
    [Difficulty.Medium, false],
    [Difficulty.Hard, true],
    [Difficulty.Impossible, true],
  ])(
    "%s: spots a leader with 5x the field's median land: %s",
    async (difficulty, expected) => {
      const { game, leader } = await setupStripes(
        difficulty,
        [20, 100, 20, 60],
      );
      expect(findRunawayLeader(game) === leader).toBe(expected);
    },
  );

  it.each([
    [Difficulty.Hard, false],
    [Difficulty.Impossible, true],
  ])(
    "%s: spots a leader with 3.4x the field's median land: %s",
    async (difficulty, expected) => {
      const { game, leader } = await setupStripes(difficulty, [25, 85, 25, 65]);
      expect(findRunawayLeader(game) === leader).toBe(expected);
    },
  );

  it("Impossible: 2.25x the field's median land is no runaway lead", async () => {
    const { game } = await setupStripes(
      Difficulty.Impossible,
      [30, 90, 40, 40],
    );
    expect(findRunawayLeader(game)).toBeNull();
  });

  it("Impossible: spots a leader racing one rival once it dwarfs everyone else", async () => {
    // Only 1.4x the runner-up's land, but 6.7x the field's median
    const { game, leader } = await setupStripes(
      Difficulty.Impossible,
      [15, 100, 15, 70],
    );
    expect(findRunawayLeader(game)).toBe(leader);
  });

  it("Impossible: nobody runs away in the first 8 minutes", async () => {
    const { game } = await setupStripes(
      Difficulty.Impossible,
      undefined,
      GameMode.FFA,
      7,
    );
    expect(findRunawayLeader(game)).toBeNull();
  });

  it("ignores team games", async () => {
    const { game } = await setupStripes(
      Difficulty.Impossible,
      undefined,
      GameMode.Team,
    );
    expect(findRunawayLeader(game)).toBeNull();
  });
});

describe("Attacking a runaway leader - end-to-end via maybeAttack", () => {
  function attacksOn(spy: { mock: { calls: any[][] } }, target: Player) {
    return spy.mock.calls
      .map((c) => c[0])
      .filter(
        (e): e is AttackExecution =>
          e instanceof AttackExecution && e.targetID() === target.id(),
      );
  }

  // The nation is well above its trigger ratio; the runner-up is too strong
  // to be a juicy target but still weaker than the nation.
  function setTroops(game: Game, nation: Player, runnerUp: Player) {
    nation.setTroops(Math.floor(game.config().maxTroops(nation) * 0.7));
    runnerUp.setTroops(Math.floor(nation.troops() * 0.8));
  }

  it.each([
    [Difficulty.Easy, false],
    [Difficulty.Medium, true],
    [Difficulty.Hard, true],
    [Difficulty.Impossible, true],
  ])(
    "%s: joins a coalition against the runaway leader once someone presses it: %s",
    async (difficulty, expected) => {
      const { game, helper, leader, nation, runnerUp, attackBehavior } =
        await setupStripes(difficulty);
      setTroops(game, nation, runnerUp);
      leader.setTroops(400_000);
      helper.setTroops(300_000);
      game.addExecution(new AttackExecution(200_000, helper, leader.id()));
      // The armies take their places
      for (let i = 0; i < 6; i++) game.executeNextTick();

      const spy = vi.spyOn(game, "addExecution");
      attackBehavior.maybeAttack();

      expect(attacksOn(spy, leader).length > 0).toBe(expected);
    },
  );

  it.each([Difficulty.Hard, Difficulty.Impossible])(
    "%s: won't attack the runaway leader alone with less than 20% of its home troops",
    async (difficulty) => {
      const { game, leader, nation, runnerUp, attackBehavior } =
        await setupStripes(difficulty);
      setTroops(game, nation, runnerUp);
      leader.setTroops(1_500_000);

      const spy = vi.spyOn(game, "addExecution");
      attackBehavior.maybeAttack();

      expect(attacksOn(spy, leader)).toHaveLength(0);
    },
  );

  it.each([Difficulty.Medium, Difficulty.Hard, Difficulty.Impossible])(
    "%s: joins the coalition even when two others press the runaway leader",
    async (difficulty) => {
      const { game, helper, leader, nation, runnerUp, attackBehavior } =
        await setupStripes(difficulty);
      // A second helper takes the bottom half of the helper's stripe
      const helper2 = game.addPlayer(
        new PlayerInfo("helper2", PlayerType.Human, null, "helper2_id"),
      );
      const height = game.map().height();
      for (let x = 0; x < 10; x++) {
        for (let y = height / 2; y < height; y++) {
          helper2.conquer(game.ref(x, y));
        }
      }
      setTroops(game, nation, runnerUp);
      leader.setTroops(400_000);
      helper.setTroops(300_000);
      helper2.setTroops(300_000);
      game.addExecution(new AttackExecution(200_000, helper, leader.id()));
      game.addExecution(new AttackExecution(200_000, helper2, leader.id()));
      // The armies take their places
      for (let i = 0; i < 6; i++) game.executeNextTick();

      const spy = vi.spyOn(game, "addExecution");
      attackBehavior.maybeAttack();

      expect(attacksOn(spy, leader)).toHaveLength(1);
    },
  );
});
