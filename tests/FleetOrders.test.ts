/** SovNation: a country's missions at sea, from the order to the way home. */

import type { FleetCount } from "@sovnation/engine-api/game/Fleets";
import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { SEA_FIRE_RANGE } from "@sovnation/engine-lib/game/SeaRules";
import { ArmyFieldExecution } from "@sovnation/engine/execution/ArmyFieldExecution";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import { CoastalBatteryExecution } from "@sovnation/engine/execution/CoastalBatteryExecution";
import {
  FleetChangeExecution,
  FleetOrderExecution,
  SinkShipExecution,
} from "@sovnation/engine/execution/fleet/FleetOrderExecution";
import { MoveWarshipExecution } from "@sovnation/engine/execution/MoveWarshipExecution";
import { BOARD_RADIUS } from "@sovnation/engine/execution/TransportShipExecution";
import { isCovered } from "@sovnation/engine/execution/utils/NavalCombat";
import { WarshipExecution } from "@sovnation/engine/execution/WarshipExecution";
import { armyField } from "@sovnation/engine/game/ArmyField";
import { fightingFront } from "@sovnation/engine/game/FightingFront";
import type { Game, Player, Unit } from "@sovnation/engine/game/Game";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { setup } from "./util/Setup";
import { expectSnapshotRoundTrip } from "./util/Snapshot";
import { declareWar, executeTicks } from "./util/utils";

let game: Game;
let me: Player;
let foe: Player;

/** Off the coast of West Africa, which runs from north to south here. */
const SEA = 800;
const BORDER = 390;
const at = (x: number, y: number): TileRef => game.ref(x, y);

function settle(p: Player, y0: number, y1: number) {
  for (let y = y0; y < y1; y++) {
    for (let x = 830; x < 930; x++) {
      if (game.isLand(at(x, y))) p.conquer(at(x, y));
    }
  }
}

beforeEach(async () => {
  game = await setup(
    "world",
    { infiniteGold: true, instantBuild: true, infiniteTroops: true },
    [
      new PlayerInfo("me", PlayerType.Human, null, "me_id"),
      new PlayerInfo("foe", PlayerType.Human, null, "foe_id"),
    ],
  );
  me = game.player("me_id");
  foe = game.player("foe_id");
  settle(me, 340, BORDER);
  settle(foe, BORDER, 440);
});

function shore(p: Player, y: number): TileRef {
  for (let x = 830; x < 900; x++) {
    if (game.isShore(at(x, y)) && game.owner(at(x, y)) === p) return at(x, y);
  }
  throw new Error("no shore there");
}

function ship(p: Player, x: number, y: number): Unit {
  const tile = at(x, y);
  const u = p.buildUnit(UnitType.Warship, tile, { patrolTile: tile });
  game.addExecution(new WarshipExecution(u));
  return u;
}

const fleet = (n: number, x = SEA, y = 360) =>
  Array.from({ length: n }, (_, i) => ship(me, x - i * 12, y));

function give(
  order: "send" | "support" | "land" | "hold" | "hunt",
  tile: TileRef,
  ships: FleetCount,
  share?: number,
) {
  game.addExecution(new FleetOrderExecution(me, { order, tile, ships, share }));
  executeTicks(game, 2);
}

const crew = () => me.units(UnitType.Warship).filter((s) => s.missionId());
const far = (u: Unit, t: TileRef) =>
  Math.sqrt(game.euclideanDistSquared(u.tile(), t));

describe("an order", () => {
  test("takes the nearest ships, and calls them home when it is off", () => {
    me.buildUnit(UnitType.Port, shore(me, 350), {});
    const [a, b, c] = fleet(3);
    const there = at(700, 380);
    give("send", there, [2, 0, 0]);
    // The third one lies the closest to it.
    expect(c.missionId()).toBe(1);
    expect(b.missionId()).toBe(1);
    expect(a.missionId()).toBeNull();
    executeTicks(game, 200);
    expect(far(c, there)).toBeLessThan(25);
    expect(far(b, there)).toBeLessThan(25);

    game.addExecution(new FleetChangeExecution(me, 1, [0, 0, 0]));
    executeTicks(game, 200);
    expect(me.fleetMissions).toHaveLength(0);
    expect(c.missionId()).toBeNull();
    expect(far(c, shore(me, 350))).toBeLessThan(130);
  });

  test("shows its owner where it is at", () => {
    const setFleet = vi.spyOn(me, "setFleet");
    fleet(2);
    give("send", at(700, 380), [2, 0, 0]);
    executeTicks(game, 12);
    const [shown] = setFleet.mock.lastCall![0]!;
    expect(shown.order).toBe("send");
    expect(shown.wanted).toEqual([2, 0, 0]);
    expect(shown.ships).toHaveLength(2);
    expect(shown.stage).toBe("sailing");
    executeTicks(game, 200);
    expect(setFleet.mock.lastCall![0]![0].stage).toBe("there");
    // Nothing is told again as long as nothing changes.
    const calls = setFleet.mock.calls.length;
    executeTicks(game, 50);
    expect(setFleet.mock.calls.length).toBe(calls);
  });

  test("given ship by ship takes them off their mission", () => {
    const [a, b] = fleet(2);
    give("send", at(700, 380), [2, 0, 0]);
    game.addExecution(new MoveWarshipExecution(me, [a.id()], at(780, 420)));
    executeTicks(game, 2);
    expect(a.missionId()).toBe(2);
    expect(b.missionId()).toBe(1);
    expect(me.fleetMissions.map((m) => m.wanted[0])).toEqual([1, 1]);
    game.addExecution(new MoveWarshipExecution(me, [b.id()], at(781, 421)));
    executeTicks(game, 2);
    expect(me.fleetMissions).toHaveLength(1);
    expect(me.fleetMissions[0].wanted).toEqual([2, 0, 0]);
  });

  test("more and fewer ships", () => {
    fleet(4);
    give("hunt", at(740, 380), [1, 0, 0]);
    expect(crew()).toHaveLength(1);
    game.addExecution(new FleetChangeExecution(me, 1, [3, 0, 0]));
    executeTicks(game, 2);
    expect(crew()).toHaveLength(3);
    game.addExecution(new FleetChangeExecution(me, 1, [2, 0, 0]));
    executeTicks(game, 12);
    expect(crew()).toHaveLength(2);
  });
});

describe("a mission that lasts", () => {
  test("is joined by new ships, and by one that stands in", () => {
    me.buildUnit(UnitType.Port, shore(me, 350), {});
    fleet(2);
    give("hunt", at(780, 370), [3, 0, 0]);
    const mission = me.fleetMissions[0];
    // Two were all there was: they are what it asks for.
    expect(mission.wanted).toEqual([2, 0, 0]);
    game.addExecution(new FleetChangeExecution(me, 1, [3, 0, 0]));
    executeTicks(game, 12);
    expect(crew()).toHaveLength(2);
    ship(me, 820, 350);
    executeTicks(game, 12);
    expect(crew()).toHaveLength(3);

    const spare = ship(me, 815, 380);
    executeTicks(game, 12);
    expect(spare.missionId()).toBeNull();
    const hurt = crew()[0];
    hurt.modifyHealth(-Math.floor(hurt.maxHealth() * 0.65));
    executeTicks(game, 150);
    expect(hurt.warshipState().state).not.toBe("patrolling");
    expect(hurt.missionId()).toBe(mission.id);
    expect(spare.missionId()).toBe(mission.id);
    // Mended, there is one too many: three are on it, sound.
    executeTicks(game, 900);
    expect(crew()).toHaveLength(3);
    expect(crew().every((s) => s.warshipState().state === "patrolling")).toBe(
      true,
    );
  });
});

describe("the army's fleet", () => {
  test("is refused at peace, and follows the fighting at war", () => {
    fleet(3);
    give("support", at(900, 420), [3, 0, 0]);
    expect(me.fleetMissions).toHaveLength(0);

    declareWar(game, me, foe);
    game.addExecution(new AttackExecution(20_000, me, foe.id()));
    executeTicks(game, 3);
    give("support", at(900, 420), [3, 0, 0]);
    const [mission] = me.fleetMissions;
    expect(mission.target).toBe(foe);
    let covered = 0;
    let most = 0;
    for (let i = 0; i < 30; i++) {
      executeTicks(game, 10);
      const front = fightingFront(game, me, foe);
      if (front.length === 0) continue;
      const near = front.filter((t) =>
        crew().some((s) => far(s, t) <= SEA_FIRE_RANGE),
      ).length;
      most = Math.max(most, near / front.length);
      covered++;
    }
    expect(covered).toBeGreaterThan(5);
    expect(most).toBeGreaterThan(0.3);
  });

  test("shells the coast without a fight, and goes home with the war", () => {
    fleet(3);
    const port = foe.buildUnit(UnitType.Port, shore(foe, 425), {});
    declareWar(game, me, foe);
    give("support", at(900, 420), [3, 0, 0]);
    let isOut = false;
    for (let i = 0; i < 40 && !isOut; i++) {
      executeTicks(game, 10);
      isOut = port.isUnderConstruction();
    }
    expect(isOut).toBe(true);
    game.wars().sign(me, foe, game.ticks(), game.ticks() + 5000);
    executeTicks(game, 12);
    expect(me.fleetMissions).toHaveLength(0);
    expect(crew()).toHaveLength(0);
  });
});

describe("a landing", () => {
  let foeLand = 0;
  beforeEach(() => {
    foeLand = foe.numTilesOwned();
  });

  const battery = (y: number) => {
    const gun = foe.buildUnit(UnitType.CoastalBattery, shore(foe, y), {});
    game.addExecution(new CoastalBatteryExecution(gun));
    return gun;
  };

  test("silences the guns before the boats come near", () => {
    fleet(4);
    const gun = battery(425);
    give("land", shore(foe, 420), [4, 0, 0], 0.25);
    expect(me.fleetMissions[0].order).toBe("land");
    let near: Unit | undefined;
    for (let i = 0; i < 160 && near === undefined; i++) {
      executeTicks(game, 5);
      near = me
        .units(UnitType.TransportShip)
        .find((b) => game.euclideanDistSquared(b.tile(), gun.tile()) < 45 ** 2);
    }
    expect(near).toBeDefined();
    expect(gun.isUnderConstruction()).toBe(true);
    expect(game.wars().atWar(me, foe)).toBe(true);
    expect(me.unitCount(UnitType.TransportShip)).toBeGreaterThan(1);
    // Once ashore, or sunk, it is the army's fleet.
    executeTicks(game, 600);
    expect(foe.numTilesOwned()).toBeLessThan(foeLand);
    expect(me.fleetMissions[0]?.order ?? "support").toBe("support");
  });

  test("takes the soldiers who have walked to the coast", () => {
    game.addExecution(new ArmyFieldExecution());
    me.addTroops(200_000);
    executeTicks(game, 60);
    const field = armyField(game)!;
    fleet(4);
    give("land", shore(foe, 420), [4, 0, 0], 0.25);
    const mission = me.fleetMissions[0];
    const boats = () => me.units(UnitType.TransportShip);
    while (mission.muster === undefined) executeTicks(game, 1);
    const { from, by } = mission.muster;
    expect(game.owner(from)).toBe(me);
    expect(by).toBeGreaterThan(game.ticks());
    const wanted = me.troops() * 0.25;
    while (game.ticks() < by) {
      executeTicks(game, 1);
      expect(boats()).toHaveLength(0);
    }
    const there = field.restNear(me, from, BOARD_RADIUS);
    expect(there).toBeGreaterThan(wanted / 2);
    while (boats().length === 0) executeTicks(game, 1);
    const aboard = boats().reduce((sum, b) => sum + b.troops(), 0);
    expect(aboard).toBeGreaterThan(wanted / 2);
    expect(aboard).toBeLessThanOrEqual(there + 1);
    // They left the coast to be aboard.
    expect(field.restNear(me, from, BOARD_RADIUS)).toBeLessThan(there / 2);
  });

  test("keeps its boats out of reach when the guns win", () => {
    fleet(1);
    for (const y of [424, 430, 436]) battery(y);
    give("land", shore(foe, 434), [1, 0, 0], 0.25);
    let boats = 0;
    let closest = Infinity;
    for (let i = 0; i < 260; i++) {
      executeTicks(game, 5);
      for (const boat of me.units(UnitType.TransportShip)) {
        boats++;
        const d = game.euclideanDistSquared(boat.tile(), shore(foe, 434));
        closest = Math.min(closest, Math.sqrt(d));
      }
    }
    expect(boats).toBeGreaterThan(0);
    expect(closest).toBeGreaterThan(42);
    // They went home, whole.
    expect(me.unitCount(UnitType.TransportShip)).toBe(0);
    expect(foe.numTilesOwned()).toBe(foeLand);
  });
});

test("a warship that has enemies upon it leaves their boats alone", () => {
  const boat = me.buildUnit(UnitType.TransportShip, at(700, 360), {
    troops: 100,
    targetTile: shore(foe, 420),
  });
  // Far from the boat, it has nobody to fight first.
  expect(isCovered(game, boat, at(770, 380))).toBe(false);
  ship(me, 790, 380);
  expect(isCovered(game, boat, at(770, 380))).toBe(true);
  expect(isCovered(game, boat, at(740, 300))).toBe(false);
});

describe("a hunt", () => {
  test("goes after one enemy ship, and is over with it", () => {
    fleet(3);
    const prey = ship(foe, 640, 400);
    game.addExecution(new SinkShipExecution(me, prey.id()));
    executeTicks(game, 2);
    expect(game.wars().atWar(me, foe)).toBe(true);
    expect(crew()).toHaveLength(2);
    executeTicks(game, 900);
    expect(prey.isActive()).toBe(false);
    expect(me.fleetMissions).toHaveLength(0);
  });
});

test("a save in the middle of it all goes on the same", async () => {
  me.buildUnit(UnitType.Port, shore(me, 350), {});
  fleet(5);
  foe.buildUnit(UnitType.Port, shore(foe, 425), {});
  declareWar(game, me, foe);
  give("support", at(900, 420), [2, 0, 0]);
  give("land", shore(foe, 420), [2, 0, 0], 0.2);
  give("send", at(700, 360), [1, 0, 0]);
  executeTicks(game, 60);
  // Three orders that nobody has taken yet.
  const enemy = ship(foe, 640, 400);
  game.addExecution(
    new FleetOrderExecution(me, {
      order: "hunt",
      tile: at(760, 350),
      ships: [1, 0, 0],
    }),
    new FleetChangeExecution(me, 1, [1, 0, 0]),
    new SinkShipExecution(me, enemy.id()),
  );
  await expectSnapshotRoundTrip(game, "world", 120);
});
