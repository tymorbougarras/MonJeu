import {
  Cell,
  Difficulty,
  Nation,
  PlayerInfo,
  PlayerType,
  Relation,
} from "@sovnation/engine-api/game/GameTypes";
import { AllianceRequestExecution } from "@sovnation/engine/execution/alliance/AllianceRequestExecution";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import { NationExecution } from "@sovnation/engine/execution/NationExecution";
import { Game, Player } from "@sovnation/engine/game/Game";
import { answerPeace, offerPeace } from "@sovnation/engine/game/Peace";
import { setup } from "./util/Setup";

let game: Game;
let nation: Player;
let human: Player;

// Two equally strong neighbors: the nation west of x=10, the human east of it
async function setupNeighbors(difficulty: Difficulty) {
  game = await setup("big_plains", { difficulty });
  nation = game.addPlayer(
    new PlayerInfo("nation", PlayerType.Nation, null, "nation_id"),
  );
  human = game.addPlayer(
    new PlayerInfo("human", PlayerType.Human, null, "human_id"),
  );
  for (let x = 0; x < 20; x++) {
    for (let y = 0; y < 20; y++) {
      (x < 10 ? nation : human).conquer(game.ref(x, y));
    }
  }
  nation.addTroops(50_000);
  human.addTroops(50_000);
}

function attack(attacker: Player, target: Player, troops: number) {
  game.addExecution(new AttackExecution(troops, attacker, target.id()));
  game.executeNextTick();
}

describe("Nation relations", () => {
  test("a counterattack doesn't make the attacking nation hate its victim", async () => {
    await setupNeighbors(Difficulty.Medium);

    attack(nation, human, 5_000);
    attack(human, nation, 10_000);
    attack(human, nation, 10_000);

    expect(human.relation(nation)).toBe(Relation.Hostile);
    expect(nation.relation(human)).toBe(Relation.Neutral);
  });

  test("the aggressor stays hated when the victim hits back", async () => {
    await setupNeighbors(Difficulty.Medium);

    attack(human, nation, 5_000);
    attack(nation, human, 10_000);
    attack(human, nation, 5_000);

    expect(nation.relation(human)).toBe(Relation.Hostile);
    expect(human.relation(nation)).toBe(Relation.Neutral);
  });

  test("easy nations hate whoever hits back", async () => {
    await setupNeighbors(Difficulty.Easy);

    attack(nation, human, 5_000);
    attack(human, nation, 10_000);

    expect(nation.relation(human)).toBe(Relation.Hostile);
  });

  test("a nation never makes peace by alliance, even with a victim that fought back", async () => {
    await setupNeighbors(Difficulty.Medium);
    while (game.ticks() <= game.config().numSpawnPhaseTurns() + 1) {
      game.executeNextTick();
    }

    attack(nation, human, 5_000);
    attack(human, nation, 10_000);
    expect(human.canSendAllianceRequest(nation)).toBe(false);
    game.addExecution(new AllianceRequestExecution(human, nation.id()));
    game.executeNextTick();
    game.executeNextTick();

    expect(nation.isAlliedWith(human)).toBe(false);
    expect(nation.incomingAllianceRequests()).toHaveLength(0);
  });

  function lowestRelationWhileEmbargoed(isTemporary: boolean): Relation {
    game.addExecution(
      new NationExecution("game_id", new Nation(new Cell(5, 5), nation.info())),
    );
    human.addEmbargo(nation, isTemporary);
    let lowest = nation.relation(human);
    for (let i = 0; i < 300; i++) {
      game.executeNextTick();
      lowest = Math.min(lowest, nation.relation(human));
    }
    return lowest;
  }

  test("a nation doesn't resent the embargo its own attack triggered", async () => {
    await setupNeighbors(Difficulty.Medium);
    expect(lowestRelationWhileEmbargoed(true)).toBe(Relation.Neutral);
  });

  test("a nation resents a manual embargo", async () => {
    await setupNeighbors(Difficulty.Medium);
    expect(lowestRelationWhileEmbargoed(false)).toBe(Relation.Distrustful);
  });

  // The nation declares an embargo on the human after a bomb, say.
  async function embargoed(difficulty: Difficulty) {
    await setupNeighbors(difficulty);
    game.addExecution(
      new NationExecution("game_id", new Nation(new Cell(5, 5), nation.info())),
    );
    nation.updateRelation(human, -60);
    const seconds = (n: number) => {
      for (let i = 0; i < n * 10; i++) game.executeNextTick();
    };
    seconds(15);
    expect(nation.hasEmbargoAgainst(human)).toBe(true);
    return seconds;
  }

  test.each([
    Difficulty.Easy,
    Difficulty.Medium,
    Difficulty.Hard,
    Difficulty.Impossible,
  ])("on %s a signed peace lifts the nation's own embargo", async (level) => {
    const seconds = await embargoed(level);
    game.wars().hostile(nation, human, game.ticks());
    expect(offerPeace(game, nation, human)).toBe(true);
    expect(answerPeace(game, nation, human, true)).toBe(true);
    seconds(15);
    expect(nation.hasEmbargoAgainst(human)).toBe(false);
  });

  test("hard nations lift an embargo once calm again, impossible ones 10 minutes after it", async () => {
    let seconds = await embargoed(Difficulty.Hard);
    nation.updateRelation(human, 60);
    seconds(15);
    expect(nation.hasEmbargoAgainst(human)).toBe(false);

    seconds = await embargoed(Difficulty.Impossible);
    nation.updateRelation(human, 60);
    seconds(500);
    expect(nation.hasEmbargoAgainst(human)).toBe(true);
    seconds(100);
    expect(nation.hasEmbargoAgainst(human)).toBe(false);
  });
});
