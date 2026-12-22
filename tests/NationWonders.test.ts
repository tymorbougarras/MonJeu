import {
  Difficulty,
  PlayerInfo,
  PlayerType,
} from "@sovnation/engine-api/game/GameTypes";
import { GameMapType } from "@sovnation/engine-api/game/Maps.gen";
import { wonderTiles } from "@sovnation/engine-lib/game/Wonders";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import { NationAttackBehavior } from "@sovnation/engine/execution/nation/NationAttackBehavior";
import { NationEmojiBehavior } from "@sovnation/engine/execution/nation/NationEmojiBehavior";
import { NationStance } from "@sovnation/engine/execution/nation/NationStance";
import { NationWarshipBehavior } from "@sovnation/engine/execution/nation/NationWarshipBehavior";
import { wonderPull } from "@sovnation/engine/execution/nation/NationWonders";
import { Game, Player } from "@sovnation/engine/game/Game";
import { setup } from "./util/Setup";

let game: Game;
let west: Player;
let nation: Player;
let east: Player;

/** The Great Wall falls at x 158 of this small Earth: on the east stripe. */
async function start(difficulty: Difficulty) {
  game = await setup(
    "big_plains",
    { gameMap: GameMapType.World4000, difficulty },
    ["west", "nation", "east"].map(
      (id) => new PlayerInfo(id, PlayerType.Nation, null, id),
    ),
  );
  [west, nation, east] = ["west", "nation", "east"].map((id) =>
    game.player(id),
  );
  for (const [i, p] of [west, nation, east].entries()) {
    for (let x = 140 + i * 8; x < 148 + i * 8; x++) {
      for (let y = 0; y < 200; y++) p.conquer(game.ref(x, y));
    }
  }
  nation.setTroops(600_000);
  west.setTroops(60_000);
  east.setTroops(60_000);
}

/** The first country it goes to war with. */
function firstWar(): string | null {
  const random = new PseudoRandom(5);
  const emoji = new NationEmojiBehavior(random, game, nation);
  const behavior = new NationAttackBehavior(
    random,
    game,
    nation,
    0,
    0,
    0,
    new NationStance(random, game, nation, "conqueror"),
    emoji,
    new NationWarshipBehavior(random, game, nation, emoji),
  );
  // Neither misjudges, whatever the level: the two are alike but for the wonder.
  vi.spyOn(random, "chance").mockReturnValue(false);
  const orders = vi.spyOn(game, "addExecution");
  behavior["borders"] = behavior["scanBorders"]().borders;
  behavior["weighNeighbours"]([west, east]);
  const first = orders.mock.calls
    .map((c) => c[0])
    .find((e) => e instanceof AttackExecution);
  orders.mockRestore();
  return first instanceof AttackExecution ? first.targetID() : null;
}

describe("A wonder settles which war comes first", () => {
  it.each([
    [Difficulty.Easy, "west"],
    [Difficulty.Medium, "east"],
    [Difficulty.Hard, "east"],
    [Difficulty.Impossible, "east"],
  ])("on %s: %s", async (difficulty, target) => {
    await start(difficulty);
    expect(firstWar()).toBe(target);
  });

  it("but starts none that was not worth it", async () => {
    await start(Difficulty.Impossible);
    nation.setTroops(20_000);
    west.setTroops(900_000);
    east.setTroops(900_000);
    expect(firstWar()).toBeNull();
  });

  it("counts for more with the difficulty, up to the three that pay", async () => {
    const pulls: number[] = [];
    for (const d of [
      Difficulty.Easy,
      Difficulty.Medium,
      Difficulty.Hard,
      Difficulty.Impossible,
    ]) {
      await start(d);
      pulls.push(wonderPull(game, nation, east));
      expect(wonderPull(game, nation, west)).toBe(1);
    }
    expect(pulls).toEqual([1, 1.1, 1.2, 1.3]);
    const spots = wonderTiles(game.map()).filter((t) => t !== null);
    for (const t of spots.slice(0, 5)) east.conquer(t);
    expect(wonderPull(game, nation, east)).toBeCloseTo(1.9);
    // With two already, only one more is of any use; with three, none.
    for (const t of spots.slice(0, 2)) nation.conquer(t);
    expect(wonderPull(game, nation, east)).toBeCloseTo(1.3);
    nation.conquer(spots[2]);
    expect(wonderPull(game, nation, east)).toBe(1);
  });

  it("means nothing on a map without wonders", async () => {
    await start(Difficulty.Impossible);
    vi.spyOn(game.config(), "wonders").mockReturnValue(false);
    expect(wonderPull(game, nation, east)).toBe(1);
  });
});
