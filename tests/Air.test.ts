import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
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
import { ArmyFieldExecution } from "@sovnation/engine/execution/ArmyFieldExecution";
import { BRIDGEHEAD_TICKS } from "@sovnation/engine/execution/Bridgehead";
import { PlayerExecution } from "@sovnation/engine/execution/PlayerExecution";
import { armyField } from "@sovnation/engine/game/ArmyField";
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

  test("whose land a plane full of soldiers flies to hears of it, once", () => {
    airport(me, 30, 30);
    executeTicks(game, 2);
    me.addTroops(AIRLIFT_TROOPS_PER_LEVEL * 4);
    const warned = (to: TileRef, from: Unit | null = null) => {
      game.addExecution(new AirliftExecution(me, to, 1000, from));
      const said = [game.executeNextTick(), game.executeNextTick()].flatMap(
        (u) => u[GameUpdateType.UnitIncoming],
      );
      expect(me.units(UnitType.TransportPlane).length).toBeGreaterThan(0);
      return said.map((u) => [u.message, u.playerID]);
    };
    expect(warned(game.ref(145, 145))).toEqual([
      ["events_display.airlift_incoming", them.smallID()],
    ]);
    // Nobody's land, or mine: nobody to warn.
    expect(warned(game.ref(100, 30))).toEqual([]);
    expect(warned(game.ref(50, 50))).toEqual([]);
    // The planes of an assault, each from its own base, are told together.
    const [base] = me.units(UnitType.Airport);
    expect(warned(game.ref(145, 145), base)).toEqual([]);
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
    // Capped by the airport's level, and taken from the army once.
    expect(plane.troops()).toBe(AIRLIFT_TROOPS_PER_LEVEL);
    expect(me.troops()).toBe(pool - AIRLIFT_TROOPS_PER_LEVEL);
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

  test("a plane starts no war with whoever took the spot in the meantime", () => {
    const third = game.addPlayer(
      new PlayerInfo("third", PlayerType.Human, null, "third_id"),
    );
    airport(me, 30, 30);
    executeTicks(game, 2);
    me.addTroops(AIRLIFT_TROOPS_PER_LEVEL * 4);
    /** The spot changes hands while the plane is in the air. */
    const fly = (before: Player | null, after: Player) => {
      const said = vi.spyOn(game, "displayMessage");
      const drop = game.ref(100, 30);
      const others = [drop, ...game.neighbors(drop)];
      for (const t of others) {
        if (before !== null) before.conquer(t);
        else if (game.owner(t).isPlayer()) {
          (game.owner(t) as Player).relinquish(t);
        }
      }
      game.addExecution(new AirliftExecution(me, drop, 20_000));
      executeTicks(game, 10);
      expect(me.units(UnitType.TransportPlane)).toHaveLength(1);
      for (const t of others) after.conquer(t);
      executeTicks(game, 80);
      expect(me.units(UnitType.TransportPlane)).toHaveLength(0);
      const keys = said.mock.calls.map(([message]) => message);
      said.mockRestore();
      return {
        taken: keys.includes("events_display.airlift_taken"),
        mine: game.owner(drop) === me,
      };
    };
    const troops = me.troops();
    expect(fly(them, third)).toEqual({ taken: true, mine: false });
    expect(fly(null, third)).toEqual({ taken: true, mine: false });
    expect(game.wars().atWar(me, third)).toBe(false);
    expect(me.troops()).toBeGreaterThanOrEqual(troops - 1);
    // My own land, lost meanwhile: they came to fight for it.
    expect(fly(me, third)).toEqual({ taken: false, mine: true });
  });

  /** Flies `troops` to (x, y) and waits for the landing. */
  function airlift(x: number, y: number, troops: number): void {
    game.addExecution(new AirliftExecution(me, game.ref(x, y), troops));
    executeTicks(game, 2);
    for (let i = 0; i < 200; i++) {
      if (me.units(UnitType.TransportPlane).length === 0) return;
      executeTicks(game, 1);
    }
    throw new Error("the plane never landed");
  }

  /** `me` with an airport, `them` with a wide country around (110, 35). */
  function facingCountry(theirTroops: number): void {
    rect(them, 80, 10, 140, 60);
    airport(me, 30, 30);
    executeTicks(game, 2);
    me.addTroops(AIRLIFT_TROOPS_PER_LEVEL * 4);
    them.addTroops(theirTroops);
    // They annex the land walled in by their neighbours.
    game.addExecution(new PlayerExecution(me), new PlayerExecution(them));
  }

  test("a drop zone walled in on every side stands for a minute, then falls", () => {
    // Far too many of them for its garrison to hold.
    facingCountry(AIRLIFT_TROOPS_PER_LEVEL * 40);
    const drop = game.ref(110, 35);
    airlift(110, 35, 10_000);
    // It used to fall within two seconds.
    executeTicks(game, BRIDGEHEAD_TICKS - 50);
    expect(game.ownerID(drop)).toBe(me.smallID());
    expect(me.bridgeheads).toHaveLength(1);
    // The attack launched from it would hold it for as long as it lasts.
    for (const attack of me.outgoingAttacks()) attack.delete();
    executeTicks(game, 100);
    expect(game.ownerID(drop)).toBe(them.smallID());
    expect(me.bridgeheads).toHaveLength(0);
  });

  test("a drop zone held by enough troops stands past its minute", () => {
    game.addExecution(new ArmyFieldExecution());
    facingCountry(0);
    const drop = game.ref(110, 35);
    airlift(110, 35, AIRLIFT_TROOPS_PER_LEVEL);
    executeTicks(game, 20);
    for (const attack of me.outgoingAttacks()) attack.delete();
    executeTicks(game, BRIDGEHEAD_TICKS + 200);
    expect(game.ownerID(drop)).toBe(me.smallID());
  });

  test("a drop zone outlives a peace, then holds as it did before", () => {
    game.addExecution(new ArmyFieldExecution());
    facingCountry(0);
    airlift(110, 35, AIRLIFT_TROOPS_PER_LEVEL);
    executeTicks(game, 20);
    for (const attack of me.outgoingAttacks()) attack.delete();
    const now = game.ticks();
    game.wars().sign(me, them, now, now + BRIDGEHEAD_TICKS * 2);
    executeTicks(game, BRIDGEHEAD_TICKS * 2);
    expect(me.bridgeheads).toHaveLength(1);
    game.wars().tearUp(me, them);
    // Something moves elsewhere: both look at their land again.
    me.conquer(game.ref(62, 30));
    executeTicks(game, 200);
    expect(me.bridgeheads).toHaveLength(1);
    expect(game.ownerID(game.ref(110, 35))).toBe(me.smallID());
  });

  test("a defense post holds a drop zone past its minute", () => {
    facingCountry(AIRLIFT_TROOPS_PER_LEVEL * 40);
    const drop = game.ref(110, 35);
    airlift(110, 35, 10_000);
    me.buildUnit(UnitType.DefensePost, drop, {});
    executeTicks(game, BRIDGEHEAD_TICKS + 200);
    expect(game.ownerID(drop)).toBe(me.smallID());
  });

  test("an airlift to our own land puts its troops where it lands", () => {
    game.addExecution(new ArmyFieldExecution());
    airport(me, 15, 15);
    executeTicks(game, 2);
    me.addTroops(AIRLIFT_TROOPS_PER_LEVEL * 2);
    executeTicks(game, 20);
    const field = armyField(game)!;
    const there = game.ref(55, 55);
    const before = field.restNear(me, there, 1);
    airlift(55, 55, AIRLIFT_TROOPS_PER_LEVEL);
    executeTicks(game, 50);
    expect(field.restNear(me, there, 1)).toBeGreaterThan(
      before + AIRLIFT_TROOPS_PER_LEVEL * 0.6,
    );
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
