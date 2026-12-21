import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { AircraftCarrierExecution } from "@sovnation/engine/execution/air/AircraftCarrierExecution";
import { AirliftExecution } from "@sovnation/engine/execution/air/AirliftExecution";
import { AirportExecution } from "@sovnation/engine/execution/air/AirportExecution";
import {
  AIRDROP_HOLD,
  AIRDROP_RADIUS,
  AIRLIFT_TROOPS_PER_LEVEL,
  CARRIER_FIGHTERS,
  FIGHTER_RESPAWN_TICKS,
} from "@sovnation/engine/execution/air/AirRules";
import { CargoPlaneExecution } from "@sovnation/engine/execution/air/CargoPlaneExecution";
import { Game, Player, Unit } from "@sovnation/engine/game/Game";
import { setup } from "./util/Setup";
import { executeTicks } from "./util/utils";

/**
 * SovNation air power on big_plains (200×200, all land): airports, their
 * fighters, cargo planes and airlifts.
 */
let game: Game;
let me: Player;
let them: Player;

function rect(p: Player, x0: number, y0: number, x1: number, y1: number) {
  for (let x = x0; x < x1; x++) {
    for (let y = y0; y < y1; y++) p.conquer(game.ref(x, y));
  }
}

function airport(p: Player, x: number, y: number): Unit {
  const a = p.buildUnit(UnitType.Airport, game.ref(x, y), {});
  game.addExecution(new AirportExecution(a));
  return a;
}

describe("air power", () => {
  beforeEach(async () => {
    game = await setup("big_plains", { instantBuild: true }, [
      new PlayerInfo("me", PlayerType.Human, null, "me_id"),
      new PlayerInfo("them", PlayerType.Human, null, "them_id"),
    ]);
    me = game.player("me_id");
    them = game.player("them_id");
    rect(me, 10, 10, 60, 60);
    rect(them, 140, 140, 190, 190);
    me.addTroops(200_000);
    them.addTroops(200_000);
    executeTicks(game, 5);
  });

  test("an airport bases no fighters: those fly from carriers only", () => {
    airport(me, 30, 30);
    executeTicks(game, 400);
    expect(me.units(UnitType.FighterJet)).toHaveLength(0);
  });

  test("airports trade by air like ports by sea, enemies included", () => {
    const mine = airport(me, 20, 20);
    const theirs = airport(them, 180, 180);
    // At war: trade still flows unless there is an embargo.
    expect(me.isFriendly(them)).toBe(false);
    executeTicks(game, 600);
    const flown = [
      ...me.units(UnitType.CargoPlane),
      ...them.units(UnitType.CargoPlane),
    ];
    expect(me.tradeGold() + them.tradeGold()).toBeGreaterThan(0n);
    for (const plane of flown) {
      expect([mine, theirs]).toContain(plane.targetUnit());
    }
  });

  test("no cargo flies to a player under embargo", () => {
    airport(me, 20, 20);
    airport(them, 180, 180);
    me.addEmbargo(them, false);
    executeTicks(game, 600);
    expect(me.units(UnitType.CargoPlane)).toHaveLength(0);
    expect(them.units(UnitType.CargoPlane)).toHaveLength(0);
  });

  test("a cargo plane pays both airports' owners on landing", () => {
    const mine = airport(me, 20, 20);
    const theirs = airport(them, 180, 180);
    const goldMe = me.gold();
    const goldThem = them.gold();
    game.addExecution(new CargoPlaneExecution(me, mine, theirs));
    executeTicks(game, 2);
    const [plane] = me.units(UnitType.CargoPlane);
    expect(plane.targetUnit()).toBe(theirs);
    // ~226 tiles at 2 tiles per tick.
    executeTicks(game, 130);
    expect(plane.isActive()).toBe(false);
    expect(me.gold()).toBeGreaterThan(goldMe);
    expect(them.gold()).toBeGreaterThan(goldThem);
  });

  test("an airlift into the wilderness lands and attacks from there", () => {
    airport(me, 30, 30);
    executeTicks(game, 2);
    me.addTroops(AIRLIFT_TROOPS_PER_LEVEL * 2);
    const pool = me.troops();
    const drop = game.ref(100, 30);
    game.addExecution(
      new AirliftExecution(me, drop, AIRLIFT_TROOPS_PER_LEVEL * 1.5),
    );
    executeTicks(game, 2);
    const [plane] = me.units(UnitType.TransportPlane);
    // Capped by the airport's level.
    expect(plane.troops()).toBe(AIRLIFT_TROOPS_PER_LEVEL);
    expect(me.troops()).toBeLessThan(pool);
    executeTicks(game, 60);
    expect(me.units(UnitType.TransportPlane)).toHaveLength(0);
    expect(game.owner(drop)).toBe(me);
    expect(me.outgoingAttacks().length).toBeGreaterThan(0);
  });

  test("an airlift into a country seizes a drop zone and digs in part of its troops", () => {
    // Their land runs right up to the drop point.
    rect(them, 80, 10, 140, 60);
    airport(me, 30, 30);
    executeTicks(game, 2);
    me.addTroops(AIRLIFT_TROOPS_PER_LEVEL * 2);
    const drop = game.ref(100, 30);
    game.addExecution(
      new AirliftExecution(me, drop, AIRLIFT_TROOPS_PER_LEVEL * 1.5),
    );
    executeTicks(game, 2);
    const inFlight = me.troops();
    executeTicks(game, 60);
    expect(me.units(UnitType.TransportPlane)).toHaveLength(0);
    // The whole zone around the drop point at once, not a single tile.
    let zone = 0;
    for (let dy = -AIRDROP_RADIUS; dy <= AIRDROP_RADIUS; dy++) {
      for (let dx = -AIRDROP_RADIUS; dx <= AIRDROP_RADIUS; dx++) {
        if (dx * dx + dy * dy > AIRDROP_RADIUS * AIRDROP_RADIUS) continue;
        if (game.owner(game.ref(100 + dx, 30 + dy)) === me) zone++;
      }
    }
    expect(zone).toBeGreaterThanOrEqual(45);
    // A share of the troops holds it; the rest attacks from its edge.
    expect(me.troops()).toBeGreaterThanOrEqual(
      inFlight + Math.floor(AIRLIFT_TROOPS_PER_LEVEL * AIRDROP_HOLD) - 1,
    );
    const attack = me.outgoingAttacks().find((a) => a.target() === them);
    expect(attack).toBeDefined();
  });

  test("an airlift whose drop zone sinks flies its troops home", () => {
    airport(me, 30, 30);
    executeTicks(game, 2);
    const drop = game.ref(100, 30);
    game.addExecution(new AirliftExecution(me, drop, 10_000));
    executeTicks(game, 2);
    const inFlight = me.troops();
    game.map().setWater(drop);
    executeTicks(game, 60);
    expect(me.units(UnitType.TransportPlane)).toHaveLength(0);
    expect(me.troops()).toBeGreaterThanOrEqual(inFlight + 10_000);
  });

  test("an airlift needs an air base in range", () => {
    game.addExecution(new AirliftExecution(me, game.ref(100, 30), 10_000));
    executeTicks(game, 3);
    expect(me.units(UnitType.TransportPlane)).toHaveLength(0);
  });
});

describe("aircraft carrier", () => {
  test("is built at a port, carries fighters and sails to its station", async () => {
    game = await setup(
      "half_land_half_ocean",
      { infiniteGold: true, instantBuild: true },
      [new PlayerInfo("me", PlayerType.Human, null, "me_id")],
    );
    me = game.player("me_id");
    for (let x = 0; x < 8; x++) {
      for (let y = 0; y < 16; y++) {
        if (game.isLand(game.ref(x, y))) me.conquer(game.ref(x, y));
      }
    }
    me.buildUnit(UnitType.Port, game.ref(7, 8), {});
    const station = game.ref(14, 3);
    expect(game.isWater(station)).toBe(true);
    game.addExecution(
      new AircraftCarrierExecution({ owner: me, patrolTile: station }),
    );
    executeTicks(game, 2);
    const [carrier] = me.units(UnitType.AircraftCarrier);
    expect(carrier).toBeDefined();
    // One fighter launch every FIGHTER_RESPAWN_TICKS.
    executeTicks(game, FIGHTER_RESPAWN_TICKS * CARRIER_FIGHTERS);
    expect(carrier.tile()).toBe(station);
    expect(
      me.units(UnitType.FighterJet).filter((j) => j.targetUnit() === carrier),
    ).toHaveLength(CARRIER_FIGHTERS);
  });
});
