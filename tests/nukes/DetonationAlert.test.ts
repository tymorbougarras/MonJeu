import type { TileRef } from "@sovnation/engine-api/game/GameMap";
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
import { Harm, hitsFromText } from "@sovnation/engine-lib/game/StrikeRules";
import { ConstructionExecution } from "@sovnation/engine/execution/ConstructionExecution";
import { NukeExecution } from "@sovnation/engine/execution/NukeExecution";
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

  test("tells both sides what the bomb did, and nobody of one's own loss", () => {
    for (let y = 1; y < 3; y++) {
      attacker.conquer(game.ref(1, y));
      attacker.buildUnit(UnitType.MissileSilo, game.ref(1, y), {});
    }
    victim.addTroops(50_000);
    const city = victim.buildUnit(UnitType.City, game.ref(15, 15), {});
    const drop = (tile: TileRef) => {
      const before = victim.troops();
      game.addExecution(
        new NukeExecution(UnitType.AtomBomb, attacker, tile, game.ref(1, 1)),
      );
      const said: DisplayMessageUpdate[] = [];
      for (let i = 0; i < 100; i++) {
        said.push(
          ...game
            .executeNextTick()
            [GameUpdateType.DisplayEvent].filter((u) =>
              u.message.startsWith("events_display.bomb_"),
            ),
        );
      }
      return { said, lost: before - victim.troops() };
    };
    const { said, lost } = drop(game.ref(15, 15));
    expect(city.isActive()).toBe(false);
    expect(said.map((u) => [u.message, u.playerID, u.focusPlayerID])).toEqual([
      ["events_display.bomb_report", attacker.smallID(), victim.smallID()],
      ["events_display.bomb_suffered", victim.smallID(), attacker.smallID()],
    ]);
    for (const { params } of said) {
      expect([...hitsFromText(String(params?.hits))]).toEqual([
        [city.id(), Harm.Razed],
      ]);
      expect(params?.lost).toBeCloseTo(lost, -1);
    }
    expect(lost).toBeGreaterThan(0);
    // On land of nobody, or of one's own: nothing to report.
    attacker.conquer(game.ref(60, 60));
    expect(drop(game.ref(60, 60)).said).toEqual([]);
  });
});
