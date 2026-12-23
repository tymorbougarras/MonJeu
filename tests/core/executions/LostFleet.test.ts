import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  type DisplayMessageUpdate,
  GameUpdateType,
} from "@sovnation/engine-api/game/GameUpdates";
import { PORTLESS_FLEET_TICKS } from "@sovnation/engine/execution/LostFleet";
import { PlayerExecution } from "@sovnation/engine/execution/PlayerExecution";
import { Game, Player, Unit } from "@sovnation/engine/game/Game";
import { beforeEach, describe, expect, test } from "vitest";
import { setup } from "../../util/Setup";
import { roundTrip } from "../../util/Snapshot";

let game: Game;
let owner: Player;
let invader: Player;
let port: Unit;
let told: DisplayMessageUpdate[];

function rect(p: Player, x0: number, y0: number, x1: number, y1: number) {
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) p.conquer(game.ref(x, y));
  }
}

function run(ticks: number) {
  for (let i = 0; i < ticks; i++) {
    told.push(...game.executeNextTick()[GameUpdateType.DisplayEvent]);
  }
}

const said = (who: Player) =>
  told
    .filter((m) => m.playerID === who.smallID())
    .map((m) => m.message.replace("events_display.", ""))
    .filter((m) => m.includes("fleet"));

const fleet = () =>
  owner.units(UnitType.Warship, UnitType.AircraftCarrier, UnitType.Submarine);

// Land is x 0-7, sea from x 8 on, 16 rows. The owner has a port in the south
// and, out at sea, one ship of each kind.
beforeEach(async () => {
  game = await setup("half_land_half_ocean", { infiniteGold: true }, [
    new PlayerInfo("owner", PlayerType.Human, null, "owner_id"),
    new PlayerInfo("invader", PlayerType.Human, null, "invader_id"),
  ]);
  owner = game.player("owner_id");
  invader = game.player("invader_id");
  rect(owner, 0, 0, 7, 15);
  port = owner.buildUnit(UnitType.Port, game.ref(7, 12), {});
  const at = game.ref(12, 4);
  for (const type of [
    UnitType.Warship,
    UnitType.AircraftCarrier,
    UnitType.Submarine,
  ] as const) {
    owner.buildUnit(type, at, { patrolTile: at });
  }
  game.addExecution(new PlayerExecution(owner));
  told = [];
  run(3);
});

describe("the fleet of an invaded country without a port", () => {
  test("is scuttled after a while, and both sides hear of it", () => {
    rect(invader, 0, 8, 7, 15);
    run(20);
    expect(owner.units(UnitType.Port)).toHaveLength(0);
    expect(fleet()).toHaveLength(3);
    expect(said(owner)).toEqual(["fleet_without_port"]);

    run(PORTLESS_FLEET_TICKS);
    expect(fleet()).toHaveLength(0);
    expect(said(owner)).toEqual([
      "fleet_without_port",
      "fleet_without_port",
      "fleet_scuttled",
    ]);
    // Told at once, and again with half a minute left.
    expect(
      told
        .filter((m) => m.message.endsWith("fleet_without_port"))
        .map((m) => m.params?.seconds),
    ).toEqual([90, 30]);
    expect(said(invader)).toEqual(["enemy_fleet_scuttled"]);
    expect(owner.isAlive()).toBe(true);
  });

  test("is safe again as soon as a port is begun", () => {
    rect(invader, 0, 8, 7, 15);
    run(PORTLESS_FLEET_TICKS - 50);
    owner.buildUnit(UnitType.Port, game.ref(7, 2), {});
    run(100);
    expect(fleet()).toHaveLength(3);
  });

  test("stays when the port was lost without an invasion", () => {
    port.delete();
    run(PORTLESS_FLEET_TICKS + 50);
    expect(fleet()).toHaveLength(3);
    expect(said(owner)).toEqual([]);
  });

  test("counts on after a save is loaded", async () => {
    rect(invader, 0, 8, 7, 15);
    run(500);
    const { restored } = await roundTrip(game, "half_land_half_ocean");
    game = restored;
    owner = game.player("owner_id");
    run(PORTLESS_FLEET_TICKS - 520);
    expect(fleet()).toHaveLength(3);
    run(60);
    expect(fleet()).toHaveLength(0);
  });
});
