import {
  CheatAttack,
  CheatOrder,
  CheatOrderSchema,
  CheatRefusal,
} from "@sovnation/engine-api/Cheats";
import {
  GameMapType,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  CheatUpdate,
  GameUpdateType,
} from "@sovnation/engine-api/game/GameUpdates";
import { WorldEventKind } from "@sovnation/engine-lib/game/WorldEvents";
import { CheatOrderExecution } from "@sovnation/engine/execution/cheat/CheatOrderExecution";
import { PlayerExecution } from "@sovnation/engine/execution/PlayerExecution";
import { WorldEventsExecution } from "@sovnation/engine/execution/WorldEventsExecution";
import { Game, Player } from "@sovnation/engine/game/Game";
import { worldEvents } from "@sovnation/engine/game/WorldEventState";
import { setup } from "./util/Setup";
import { expectSnapshotRoundTrip } from "./util/Snapshot";

/**
 * SovNation: the solo test panel's fleets, planes and combined attacks on the
 * real Earth map. `me` holds Tunisia's coast, `them` Sicily, and neither has
 * a port, a ship or a plane: the orders bring what they need.
 */
const WORLD = "../../../resources/maps/world4000";
const SICILY: [number, number] = [2086, 614];
const TUNIS: [number, number] = [2040, 648];
/** On the other side of the ocean. */
const BRAZIL: [number, number] = [1470, 1236];

let game: Game;
let me: Player;
let them: Player;

function land(p: Player, x: number, y: number, r: number) {
  for (let dx = -r; dx <= r; dx++) {
    for (let dy = -r; dy <= r; dy++) {
      const t = game.ref(x + dx, y + dy);
      if (game.isLand(t) && !game.isImpassable(t)) p.conquer(t);
    }
  }
}

function order(o: CheatOrder): CheatRefusal | null {
  game.addExecution(
    new CheatOrderExecution(me, CheatOrderSchema.parse(o), "game"),
  );
  game.executeNextTick();
  const seen = game.executeNextTick()[GameUpdateType.Cheat] as CheatUpdate[];
  expect(seen).toHaveLength(1);
  return seen[0].refusal;
}

function strike(by: Player, attack: CheatAttack, at: [number, number], n = 2) {
  return order({
    do: "attack",
    player: by.id(),
    attack,
    tile: game.ref(...at),
    share: 0.5,
    count: n,
  });
}

/** Runs until `seen` holds, and says whether it ever did. */
function until(ticks: number, seen: () => boolean): boolean {
  for (let i = 0; i < ticks; i++) {
    if (seen()) return true;
    game.executeNextTick();
  }
  return seen();
}

describe("the test panel's fleets and combined attacks", () => {
  beforeEach(async () => {
    game = await setup(WORLD, { gameMap: GameMapType.World4000 }, [
      new PlayerInfo("me", PlayerType.Human, null, "me_id"),
      new PlayerInfo("them", PlayerType.Nation, null, "them_id"),
    ]);
    me = game.player("me_id");
    them = game.player("them_id");
    land(me, ...TUNIS, 20);
    land(them, ...SICILY, 16);
    me.setSpawnTile(game.ref(...TUNIS));
    them.setSpawnTile(game.ref(...SICILY));
    for (const p of [me, them]) {
      p.addTroops(1_000_000);
      game.addExecution(new PlayerExecution(p));
    }
    game.executeNextTick();
  });

  test("ships anywhere at sea, for anyone, without a port", () => {
    const put = (unit: UnitType, tile: [number, number], count: number) =>
      order({
        do: "place",
        player: "them_id",
        unit,
        tile: game.ref(...tile),
        level: 1,
        count,
      });
    expect(put(UnitType.Warship, [2075, 632], 6)).toBe(null);
    expect(them.units(UnitType.Warship)).toHaveLength(6);
    put(UnitType.AircraftCarrier, [2075, 632], 1);
    put(UnitType.Submarine, [2075, 632], 2);
    expect(them.units(UnitType.AircraftCarrier)).toHaveLength(1);
    expect(them.units(UnitType.Submarine)).toHaveLength(2);
    for (let i = 0; i < 50; i++) game.executeNextTick();
    expect(them.units(UnitType.Warship)).toHaveLength(6);
    // The middle of the Sahara has no water.
    expect(put(UnitType.Warship, [2000, 760], 1)).toBe("needs_water");
  });

  test("a port and a battery find the shore beside the click", () => {
    for (const unit of [UnitType.Port, UnitType.CoastalBattery]) {
      expect(
        order({
          do: "place",
          player: "me_id",
          unit,
          tile: game.ref(...TUNIS),
          level: 1,
          count: 1,
        }),
      ).toBe(null);
      const [built] = me.units(unit);
      expect(game.isShore(built.tile())).toBe(true);
    }
  });

  test("bombers come with a base of their own", () => {
    expect(
      order({
        do: "place",
        player: "me_id",
        unit: UnitType.Bomber,
        tile: game.ref(...TUNIS),
        level: 1,
        count: 3,
      }),
    ).toBe(null);
    until(3, () => false);
    expect(me.units(UnitType.Airport)).toHaveLength(1);
    expect(me.units(UnitType.Bomber)).toHaveLength(3);
  });

  test("a salvo from submarines brought there", () => {
    expect(strike(them, "salvo", TUNIS)).toBe(null);
    expect(
      until(120, () => them.units(UnitType.CruiseMissile).length > 0),
    ).toBe(true);
  });

  test("bombers take off and hit", () => {
    order({
      do: "place",
      player: "me_id",
      unit: UnitType.City,
      tile: game.ref(...TUNIS),
      level: 2,
      count: 1,
    });
    const [city] = me.units(UnitType.City);
    expect(
      order({
        do: "attack",
        player: "them_id",
        attack: "bombers",
        tile: city.tile(),
        share: 0.5,
        count: 3,
      }),
    ).toBe(null);
    expect(until(400, () => city.isUnderConstruction())).toBe(true);
  });

  test("paratroopers jump on the coast across the strait", () => {
    expect(strike(them, "assault", TUNIS)).toBe(null);
    expect(
      until(300, () => them.units(UnitType.TransportPlane).length > 0),
    ).toBe(true);
    expect(until(400, () => game.owner(game.ref(...TUNIS)) === them)).toBe(
      true,
    );
  });

  test("a landing under a carrier", () => {
    expect(strike(them, "landing", TUNIS)).toBe(null);
    expect(them.units(UnitType.AircraftCarrier)).toHaveLength(1);
    expect(
      until(300, () => them.units(UnitType.TransportShip).length > 0),
    ).toBe(true);
  });

  test("an attack across the sea takes boats", () => {
    expect(strike(them, "attack", TUNIS)).toBe(null);
    expect(until(20, () => them.units(UnitType.TransportShip).length > 0)).toBe(
      true,
    );
  });

  test("and on another continent a carrier too", () => {
    land(me, ...BRAZIL, 12);
    expect(strike(them, "attack", BRAZIL)).toBe(null);
    expect(until(20, () => them.units(UnitType.TransportShip).length > 0)).toBe(
      true,
    );
  });

  test("a blockade closes the port", () => {
    expect(strike(them, "blockade", TUNIS)).toBe("no_port");
    order({
      do: "place",
      player: "me_id",
      unit: UnitType.Port,
      tile: game.ref(...TUNIS),
      level: 1,
      count: 1,
    });
    expect(strike(them, "blockade", TUNIS)).toBe(null);
    expect(them.units(UnitType.Warship).length).toBeGreaterThan(1);
  });

  test("without rules: bombs without a silo, a farm in the desert", () => {
    const sahara = me.numTilesOwned();
    expect(sahara).toBeGreaterThan(100);
    const [tile] = me.tiles();
    expect(me.canBuild(UnitType.OilWell, tile)).toBe(false);
    order({ do: "rules", rules: { lawless: true, gold: "me", unlock: "me" } });
    until(3, () => false);
    expect(me.canBuild(UnitType.OilWell, tile)).not.toBe(false);
    expect(me.canBuild(UnitType.AtomBomb, game.ref(...SICILY))).not.toBe(false);
    expect(me.canBuild(UnitType.Warship, game.ref(2075, 632))).not.toBe(false);
    expect(them.canBuild(UnitType.OilWell, [...them.tiles()][0])).toBe(false);
  });

  test("a world event where I click", () => {
    game.addExecution(new WorldEventsExecution(7));
    until(2, () => false);
    expect(
      order({
        do: "event",
        kind: WorldEventKind.Earthquake,
        tile: game.ref(...SICILY),
      }),
    ).toBe(null);
    const [quake] = worldEvents(game);
    expect(quake.kind).toBe(WorldEventKind.Earthquake);
    expect(quake.tile).toBe(game.ref(...SICILY));
    expect(order({ do: "event", kind: WorldEventKind.Earthquake })).toBe(
      "running",
    );
    until(400, () => false);
  });

  test("a sea full of ships", () => {
    expect(order({ do: "crowd", crowd: "ships", amount: 5 })).toBe(null);
    expect(them.units(UnitType.Warship)).toHaveLength(10);
    expect(them.units(UnitType.Submarine)).toHaveLength(5);
  });

  test("an order between its two halves survives a save", async () => {
    expect(strike(them, "salvo", TUNIS)).toBe(null);
    strike(them, "bombers", TUNIS);
    await expectSnapshotRoundTrip(game, WORLD, 20);
  }, 30_000);
});
