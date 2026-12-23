import {
  MessageType,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { Game, Player } from "@sovnation/engine/game/Game";
import { setup } from "../../util/Setup";

describe("UnitImpl", () => {
  let game: Game;
  let owner: Player;

  beforeEach(async () => {
    game = await setup(
      "half_land_half_ocean",
      { infiniteGold: true, instantBuild: true },
      [new PlayerInfo("owner", PlayerType.Human, null, "owner")],
    );
    owner = game.player("owner");
    game.displayMessage = vi.fn();
  });

  test.each([
    [UnitType.TransportShip, "unit_type.boat"],
    [UnitType.Warship, "unit_type.warship"],
    [UnitType.AircraftCarrier, "unit_type.aircraft_carrier"],
    [UnitType.Submarine, "unit_type.submarine"],
  ])("sends the translation key when a %s is destroyed", (type, unit) => {
    const ship = owner.buildUnit(type, game.ref(8, 10), {});

    ship.delete();

    expect(game.displayMessage).toHaveBeenCalledWith(
      "events_display.unit_destroyed",
      MessageType.UNIT_DESTROYED,
      owner.id(),
      undefined,
      { unit },
      ship.id(),
      // Nobody did it: nobody to look at, nowhere to go.
      undefined,
      undefined,
    );
  });

  test("says how many soldiers go down with a boat", () => {
    const boat = owner.buildUnit(UnitType.TransportShip, game.ref(8, 10), {
      troops: 25_000,
    });

    boat.delete();

    expect(game.displayMessage).toHaveBeenCalledWith(
      "events_display.boat_sunk_with",
      MessageType.UNIT_DESTROYED,
      owner.id(),
      undefined,
      { troops: "2.50K" },
      boat.id(),
      undefined,
      undefined,
    );
  });
});
