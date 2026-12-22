import {
  MessageType,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { TransportShipExecution } from "@sovnation/engine/execution/TransportShipExecution";
import { setup } from "../../util/Setup";
import { executeTicks } from "../../util/utils";

describe("TransportShipExecution", () => {
  test("incoming naval invasion warning uses a translation key", async () => {
    const game = await setup("ocean_and_land", { infiniteGold: true }, [
      new PlayerInfo("attacker", PlayerType.Nation, null, "attacker_id"),
      new PlayerInfo("target", PlayerType.Nation, null, "target_id"),
    ]);
    const attacker = game.player("attacker_id");
    const target = game.player("target_id");
    let targetTile: number | undefined;

    game.map().forEachTile((tile) => {
      if (!game.map().isLand(tile)) return;
      if (game.x(tile) <= 7) {
        attacker.conquer(tile);
      } else if (game.x(tile) >= 14) {
        target.conquer(tile);
        targetTile ??= tile;
      }
    });
    attacker.setTroops(100_000);

    expect(targetTile).toBeDefined();
    const displayIncomingSpy = vi.spyOn(game, "displayIncomingUnit");
    game.addExecution(
      new TransportShipExecution(attacker, targetTile!, 10_000),
    );
    executeTicks(game, 2);

    expect(displayIncomingSpy).toHaveBeenCalledWith(
      expect.any(Number),
      "events_display.naval_invasion_inbound",
      MessageType.NAVAL_INVASION_INBOUND,
      target.id(),
    );
    expect(attacker.units(UnitType.TransportShip)).toHaveLength(1);
  });

  test("floors boat troops and rejects empty or sub-unit launches", async () => {
    const game = await setup("ocean_and_land", { infiniteGold: true }, [
      new PlayerInfo("attacker", PlayerType.Human, null, "attacker_id"),
      new PlayerInfo("target", PlayerType.Human, null, "target_id"),
    ]);
    const a = game.player("attacker_id");
    const b = game.player("target_id");
    let dst = 0;
    game.map().forEachTile((t) => {
      if (!game.map().isLand(t)) return;
      if (game.x(t) <= 7) a.conquer(t);
      else if (game.x(t) >= 14) {
        b.conquer(t);
        dst ||= t;
      }
    });
    a.setTroops(100);
    game.addExecution(new TransportShipExecution(a, dst, 0.9));
    executeTicks(game, 1);
    expect(a.units(UnitType.TransportShip)).toHaveLength(0);
    game.addExecution(new TransportShipExecution(a, dst, 10.9));
    executeTicks(game, 1);
    const [boat] = a.units(UnitType.TransportShip);
    expect(boat.troops()).toBe(10);
  });

  // SovNation: a boat whose coast changed hands used to land all the same. It
  // took one tile, even under the truce, and had nobody to fight there: a
  // beach of one tile stayed stuck in a country it was not at war with.
  describe("the coast it sailed for changed hands", () => {
    async function sail() {
      const game = await setup("ocean_and_land", { infiniteGold: true }, [
        new PlayerInfo("sailor", PlayerType.Human, null, "sailor_id"),
        new PlayerInfo("other", PlayerType.Human, null, "other_id"),
      ]);
      const sailor = game.player("sailor_id");
      const other = game.player("other_id");
      const island: number[] = [];
      game.map().forEachTile((t) => {
        if (!game.map().isLand(t)) return;
        if (game.x(t) <= 7) sailor.conquer(t);
        else if (game.x(t) >= 14) island.push(t);
      });
      sailor.setTroops(10_000);
      game.addExecution(new TransportShipExecution(sailor, island[0], 1_000));
      return { game, sailor, other, island };
    }

    test("free land taken on the way: the boat sails home whole", async () => {
      const { game, sailor, other, island } = await sail();
      executeTicks(game, 2);
      expect(sailor.units(UnitType.TransportShip)).toHaveLength(1);
      expect(sailor.troops()).toBe(9_000);
      for (const t of island) other.conquer(t);
      const message = vi.spyOn(game, "displayMessage");

      executeTicks(game, 80);
      expect(other.numTilesOwned()).toBe(island.length);
      expect(sailor.units(UnitType.TransportShip)).toHaveLength(0);
      expect(sailor.troops()).toBe(10_000);
      expect(sailor.outgoingAttacks()).toHaveLength(0);
      expect(message).toHaveBeenCalledTimes(1);
      expect(message.mock.calls[0][0]).toBe("events_display.boat_land_taken");
    });

    test("its owner became an ally on the way: not one tile is taken", async () => {
      const { game, sailor, other, island } = await sail();
      for (const t of island) other.conquer(t);
      executeTicks(game, 2);
      expect(sailor.units(UnitType.TransportShip)).toHaveLength(1);
      sailor.createAllianceRequest(other)!.accept();

      executeTicks(game, 80);
      expect(other.numTilesOwned()).toBe(island.length);
      expect(sailor.troops()).toBe(10_000);
    });

    test("still free: it lands and settles", async () => {
      const { game, sailor, island } = await sail();
      executeTicks(game, 80);
      expect(island.every((t) => game.owner(t) === sailor)).toBe(true);
    });
  });
});
