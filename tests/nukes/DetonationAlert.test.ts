import {
  MessageType,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  DisplayMessageUpdate,
  GameUpdateType,
} from "@sovnation/engine-api/game/GameUpdates";
import { ConstructionExecution } from "@sovnation/engine/execution/ConstructionExecution";
import { Game, Player } from "@sovnation/engine/game/Game";
import { setup } from "../util/Setup";
import { TestConfig } from "../util/TestConfig";

class FastNukeTestConfig extends TestConfig {
  nukeSpeed(_: UnitType): number {
    return 50;
  }
}

// SovNation: the alert of a bomb that landed on me names who sent it and
// carries the tile it hit, so the alert can take the camera there.
describe("detonation alert", () => {
  let game: Game;
  let attacker: Player;
  let victim: Player;

  beforeEach(async () => {
    const a = new PlayerInfo("a", PlayerType.Human, null, "a");
    const v = new PlayerInfo("v", PlayerType.Human, null, "v");
    game = await setup(
      "plains",
      { infiniteGold: true, instantBuild: true },
      [a, v],
      undefined,
      FastNukeTestConfig,
    );
    attacker = game.player(a.id);
    victim = game.player(v.id);
    attacker.conquer(game.ref(1, 1));
    for (let x = 10; x < 20; x++) {
      for (let y = 10; y < 20; y++) victim.conquer(game.ref(x, y));
    }
  });

  test("names the sender and the tile the bomb hit", () => {
    game.addExecution(
      new ConstructionExecution(attacker, UnitType.MissileSilo, game.ref(1, 1)),
    );
    game.executeNextTick();
    game.executeNextTick();
    const target = game.ref(15, 15);
    game.addExecution(
      new ConstructionExecution(attacker, UnitType.AtomBomb, target),
    );
    const alerts: DisplayMessageUpdate[] = [];
    for (let i = 0; i < 200 && alerts.length === 0; i++) {
      const updates = game.executeNextTick();
      for (const u of updates[GameUpdateType.DisplayEvent]) {
        if (u.messageType === MessageType.NUKE_DETONATED) alerts.push(u);
      }
    }
    expect(alerts).toHaveLength(1);
    expect(alerts[0].playerID).toBe(victim.smallID());
    expect(alerts[0].focusPlayerID).toBe(attacker.smallID());
    expect(alerts[0].focusTile).toBe(target);
    expect(alerts[0].params?.name).toBe(attacker.displayName());
  });
});
