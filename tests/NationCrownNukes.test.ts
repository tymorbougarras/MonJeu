import {
  Difficulty,
  PlayerInfo,
  PlayerType,
} from "@sovnation/engine-api/game/GameTypes";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { NationAttackBehavior } from "@sovnation/engine/execution/nation/NationAttackBehavior";
import { NationEmojiBehavior } from "@sovnation/engine/execution/nation/NationEmojiBehavior";
import { NationNukeBehavior } from "@sovnation/engine/execution/nation/NationNukeBehavior";
import { NationStance } from "@sovnation/engine/execution/nation/NationStance";
import { NationWarshipBehavior } from "@sovnation/engine/execution/nation/NationWarshipBehavior";
import { Game, Player } from "@sovnation/engine/game/Game";
import { setup } from "./util/Setup";

type Widths = {
  leader: number;
  near: number;
  runnerUp: number;
  far: number;
  unowned?: number;
};

/**
 * Full-height stripes on the 200x200 all-land map, left to right:
 * leader | near | runnerUp | far | unowned. "near" borders the leader,
 * "far" doesn't. Each column is half a percent of the map. The game clock
 * reads 8 minutes past the spawn phase, when leads start to count.
 */
async function setupStripes(
  difficulty: Difficulty,
  widths: Widths,
  winThresholdTenths?: number,
) {
  const game = await setup("big_plains", { difficulty, winThresholdTenths }, [
    new PlayerInfo("leader", PlayerType.Human, null, "leader_id"),
    new PlayerInfo("near", PlayerType.Nation, null, "near_id"),
    new PlayerInfo("runnerUp", PlayerType.Human, null, "runner_up_id"),
    new PlayerInfo("far", PlayerType.Nation, null, "far_id"),
  ]);
  const [leader, near, runnerUp, far] = [
    "leader_id",
    "near_id",
    "runner_up_id",
    "far_id",
  ].map((id) => game.player(id));

  const stripes: [Player | null, number][] = [
    [leader, widths.leader],
    [near, widths.near],
    [runnerUp, widths.runnerUp],
    [far, widths.far],
    [null, widths.unowned ?? 0],
  ];
  let x = 0;
  for (const [owner, width] of stripes) {
    for (const end = x + width; x < end; x++) {
      if (owner === null) continue;
      for (let y = 0; y < game.map().height(); y++) {
        owner.conquer(game.ref(x, y));
      }
    }
  }
  expect(x).toBe(game.map().width());
  vi.spyOn(game, "ticks").mockReturnValue(
    game.config().numSpawnPhaseTurns() + 8 * 600,
  );

  return { game, leader, near, far };
}

function nukeTarget(game: Game, nation: Player): Player | null {
  const emojiBehavior = new NationEmojiBehavior(
    new PseudoRandom(42),
    game,
    nation,
  );
  const allianceBehavior = new NationStance(new PseudoRandom(42), game, nation);
  const attackBehavior = new NationAttackBehavior(
    new PseudoRandom(42),
    game,
    nation,
    0.5,
    0.3,
    0.2,
    allianceBehavior,
    emojiBehavior,
    new NationWarshipBehavior(
      new PseudoRandom(42),
      game,
      nation,
      emojiBehavior,
    ),
  );
  return new NationNukeBehavior(
    new PseudoRandom(42),
    game,
    nation,
    attackBehavior,
    emojiBehavior,
  ).findBestNukeTarget();
}

describe("Nations nuking the crown in FFA", () => {
  // Leader 45%, 6x everyone else, 37.5 points ahead of both nations
  const bigLead: Widths = {
    leader: 90,
    near: 15,
    runnerUp: 15,
    far: 15,
    unowned: 65,
  };

  it.each([
    [Difficulty.Easy, false, false],
    [Difficulty.Medium, true, false],
    [Difficulty.Hard, true, false],
    [Difficulty.Impossible, true, true],
  ])(
    "%s: nukes a far-ahead runaway leader as its neighbor: %s, from afar: %s",
    async (difficulty, nearNukes, farNukes) => {
      const { game, leader, near, far } = await setupStripes(
        difficulty,
        bigLead,
      );
      expect(nukeTarget(game, near) === leader).toBe(nearNukes);
      expect(nukeTarget(game, far) === leader).toBe(farNukes);
    },
  );

  it("Impossible: a distant nation holds off while the lead over it is small", async () => {
    // Leader 45%, 9x the field's median, but only 15 points ahead of far (30%)
    const { game, leader, near, far } = await setupStripes(
      Difficulty.Impossible,
      { leader: 90, near: 10, runnerUp: 10, far: 60, unowned: 30 },
    );
    expect(nukeTarget(game, near)).toBe(leader);
    expect(nukeTarget(game, far)).toBeNull();
  });

  it.each([Difficulty.Medium, Difficulty.Hard, Difficulty.Impossible])(
    "%s: leaves a leader in a close race alone",
    async (difficulty) => {
      // Leader 35%, 1.4x the field's median: well ahead of the nation, but no runaway
      const { game, near } = await setupStripes(difficulty, {
        leader: 70,
        near: 20,
        runnerUp: 60,
        far: 50,
      });
      expect(nukeTarget(game, near)).toBeNull();
    },
  );

  it.each([
    [Difficulty.Easy, 110, false],
    [Difficulty.Easy, 134, true],
    [Difficulty.Medium, 110, true],
    [Difficulty.Hard, 110, true],
    [Difficulty.Impossible, 110, true],
  ])(
    "%s: every nation nukes a leader holding %i half percents of the map: %s",
    async (difficulty, width, nukes) => {
      const { game, leader, far } = await setupStripes(difficulty, {
        leader: width,
        near: 22,
        runnerUp: 22,
        far: 22,
        unowned: 200 - 66 - width,
      });
      expect(nukeTarget(game, far) === leader).toBe(nukes);
    },
  );

  // SovNation is won with a quarter of the land: 16% is as close to the win
  // as half the land is when it takes 80%
  it.each([
    [Difficulty.Easy, 34, false],
    [Difficulty.Easy, 42, true],
    [Difficulty.Medium, 34, true],
    [Difficulty.Hard, 34, true],
    [Difficulty.Impossible, 34, true],
    [Difficulty.Medium, 28, false],
  ])(
    "%s, a win at 25%%: nukes a leader holding %i half percents of the map: %s",
    async (difficulty, width, nukes) => {
      const { game, leader, far } = await setupStripes(
        difficulty,
        {
          leader: width,
          near: width - 6,
          runnerUp: width - 6,
          far: width - 6,
          unowned: 200 - 4 * width + 18,
        },
        250,
      );
      expect(nukeTarget(game, far) === leader).toBe(nukes);
    },
  );
});
