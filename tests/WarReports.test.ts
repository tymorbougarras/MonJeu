import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  GameUpdateType,
  KillUpdate,
  LossesUpdate,
} from "@sovnation/engine-api/game/GameUpdates";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import { ShellExecution } from "@sovnation/engine/execution/ShellExecution";
import { Game, Player } from "@sovnation/engine/game/Game";
import { setup } from "./util/Setup";

// What the engine tells the client for the story of the game: who destroyed
// a unit and with which one, and what a land attack costs both sides.
describe("war reports", () => {
  let game: Game;
  let a: Player;
  let b: Player;

  const kills = () =>
    (game.executeNextTick()[GameUpdateType.Kill] ?? []) as KillUpdate[];

  /** Does `what` in the tick after this one: updates are cleared before each. */
  const during = (what: () => void) => {
    let done = false;
    game.addExecution({
      init: () => {},
      snapshot: () => ({}) as never,
      tick: () => {
        what();
        done = true;
      },
      isActive: () => !done,
      activeDuringSpawnPhase: () => true,
    });
    game.executeNextTick();
  };

  describe("kills", () => {
    beforeEach(async () => {
      game = await setup(
        "half_land_half_ocean",
        { infiniteGold: true, instantBuild: true },
        [
          new PlayerInfo("a", PlayerType.Human, null, "a_id"),
          new PlayerInfo("b", PlayerType.Human, null, "b_id"),
        ],
      );
      a = game.player("a_id");
      b = game.player("b_id");
    });

    const warship = (p: Player, y: number) =>
      p.buildUnit(UnitType.Warship, game.ref(8, y), {
        patrolTile: game.ref(8, y),
      });

    test("a shell names the ship that fired it", () => {
      const hunter = warship(a, 5);
      const prey = warship(b, 6);
      prey.modifyHealth(-(prey.health() - 1));
      game.addExecution(new ShellExecution(hunter.tile(), a, hunter, prey));
      const told: KillUpdate[] = [];
      for (let i = 0; i < 20 && prey.isActive(); i++) told.push(...kills());
      expect(prey.isActive()).toBe(false);
      expect(told).toEqual([
        {
          type: GameUpdateType.Kill,
          unit: prey.id(),
          by: a.smallID(),
          with: hunter.id(),
        },
      ]);
    });

    test("without a ship, only the country is named", () => {
      const prey = warship(b, 6);
      during(() => prey.modifyHealth(-prey.health(), a));
      expect(kills()).toEqual([
        expect.objectContaining({
          unit: prey.id(),
          by: a.smallID(),
          with: null,
        }),
      ]);
    });

    test("a unit nobody destroyed is no kill", () => {
      const ship = warship(b, 6);
      during(() => ship.delete(false));
      expect(kills()).toEqual([]);
    });
  });

  describe("losses", () => {
    beforeEach(async () => {
      game = await setup("plains", { infiniteGold: true, instantBuild: true }, [
        new PlayerInfo("a", PlayerType.Human, null, "a_id"),
        new PlayerInfo("b", PlayerType.Human, null, "b_id"),
      ]);
      a = game.player("a_id");
      b = game.player("b_id");
      for (let x = 10; x < 40; x++) {
        for (let y = 10; y < 40; y++) {
          (x < 25 ? a : b).conquer(game.ref(x, y));
        }
      }
      a.addTroops(200_000);
      b.addTroops(100_000);
    });

    const losses = () =>
      (game.executeNextTick()[GameUpdateType.Losses] ?? []) as LossesUpdate[];

    test("an attack tells what it costs its own troops", () => {
      game.addExecution(new AttackExecution(50_000, a, b.id()));
      game.executeNextTick();
      const attack = a.outgoingAttacks()[0];
      // (Those left as a garrison on the land taken are still alive.)
      const alive = () => a.troops() + attack.troops();
      let before = alive();
      let told = 0;
      let killed = 0;
      for (let i = 0; i < 15 && attack.isActive(); i++) {
        const now = losses();
        for (const l of now) {
          expect([l.attacker, l.defender]).toEqual([a.smallID(), b.smallID()]);
          told += l.lost;
          killed += l.killed;
        }
        if (!attack.isActive()) break;
        expect(
          Math.abs(before - alive() - now.reduce((n, l) => n + l.lost, 0)),
        ).toBeLessThanOrEqual(1);
        before = alive();
      }
      expect(told).toBeGreaterThan(0);
      expect(killed).toBeGreaterThan(0);
    });

    test("two attacks that meet are both told, each against everyone there", () => {
      game.addExecution(new AttackExecution(20_000, a, b.id()));
      game.addExecution(new AttackExecution(5_000, b, a.id()));
      const all: LossesUpdate[] = [];
      for (let i = 0; i < 10; i++) all.push(...losses());
      const of = (p: Player) => all.filter((l) => l.attacker === p.smallID());
      expect(of(a).length).toBeGreaterThan(0);
      expect(of(b).length).toBeGreaterThan(0);
      for (const l of all) {
        expect(l.lost).toBeGreaterThan(0);
        expect(l.killed).toBeGreaterThan(0);
      }
    });

    test("taking free land tells nothing", () => {
      game.addExecution(
        new AttackExecution(5_000, a, game.terraNullius().id()),
      );
      const all: LossesUpdate[] = [];
      for (let i = 0; i < 5; i++) all.push(...losses());
      expect(all).toEqual([]);
    });
  });
});
