import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  isAirBase,
  isCarrierInService,
} from "@sovnation/engine-lib/game/Airlift";
import {
  CARRIER_BURST_DAMAGE,
  CARRIER_MAX_HEALTH,
  CARRIER_REPAIR_PER_TICK,
  CARRIER_SIEGE_RANGE,
  CARRIER_SINK_SECONDS,
} from "@sovnation/engine-lib/game/Balance";
import { AircraftCarrierExecution } from "@sovnation/engine/execution/air/AircraftCarrierExecution";
import { CargoPlaneExecution } from "@sovnation/engine/execution/air/CargoPlaneExecution";
import { CoastalBatteryExecution } from "@sovnation/engine/execution/CoastalBatteryExecution";
import { ConstructionExecution } from "@sovnation/engine/execution/ConstructionExecution";
import { MoveWarshipExecution } from "@sovnation/engine/execution/MoveWarshipExecution";
import { SubmarineExecution } from "@sovnation/engine/execution/SubmarineExecution";
import { TradeShipExecution } from "@sovnation/engine/execution/TradeShipExecution";
import { WarshipExecution } from "@sovnation/engine/execution/WarshipExecution";
import { Game, Player, Unit } from "@sovnation/engine/game/Game";
import { setup } from "./util/Setup";
import { executeTicks } from "./util/utils";

/**
 * SovNation navy: ships spread out, warships fight as squadrons, carriers
 * rule the sea through their fighters, submarines hunt carriers, and
 * warships hunt submarines.
 */
let game: Game;
let me: Player;
let them: Player;

/** A few land tiles each, so both players are alive and can launch planes. */
function giveLand(players: Player[]) {
  let k = 0;
  const total = game.width() * game.height();
  for (let i = 0; i < total && k < 20 * players.length; i += 997) {
    if (game.isLand(i) && !game.hasOwner(i)) {
      players[k % players.length].conquer(i);
      k++;
    }
  }
}

async function smallSea(extra: PlayerInfo[] = []) {
  game = await setup(
    "half_land_half_ocean",
    { infiniteGold: true, instantBuild: true },
    [
      new PlayerInfo("me", PlayerType.Human, null, "me_id"),
      new PlayerInfo("them", PlayerType.Human, null, "them_id"),
      ...extra,
    ],
  );
  me = game.player("me_id");
  them = game.player("them_id");
  // Land is x <= 7; open water x >= 8.
  for (let y = 0; y < 8; y++) me.conquer(game.ref(0, y));
  for (let y = 8; y < 16; y++) them.conquer(game.ref(0, y));
  executeTicks(game, 2);
}

/** Open ocean on the world test map: water for 110 tiles around (CX, CY). */
const CX = 720;
const CY = 340;

async function openSea() {
  game = await setup("world", { infiniteGold: true, instantBuild: true }, [
    new PlayerInfo("me", PlayerType.Human, null, "me_id"),
    new PlayerInfo("them", PlayerType.Human, null, "them_id"),
  ]);
  me = game.player("me_id");
  them = game.player("them_id");
  giveLand([me, them]);
  for (let dx = -110; dx <= 110; dx += 10) {
    for (let dy = -110; dy <= 110; dy += 10) {
      expect(game.isWater(game.ref(CX + dx, CY + dy))).toBe(true);
    }
  }
}

function at(dx: number, dy = 0): TileRef {
  return game.ref(CX + dx, CY + dy);
}

function warship(p: Player, tile: TileRef): [Unit, WarshipExecution] {
  const w = p.buildUnit(UnitType.Warship, tile, { patrolTile: tile });
  const ex = new WarshipExecution(w);
  game.addExecution(ex);
  return [w, ex];
}

function carrier(p: Player, tile: TileRef): Unit {
  const c = p.buildUnit(UnitType.AircraftCarrier, tile, { patrolTile: tile });
  game.addExecution(new AircraftCarrierExecution(c));
  return c;
}

function submarine(p: Player, tile: TileRef): Unit {
  const s = p.buildUnit(UnitType.Submarine, tile, { patrolTile: tile });
  s.setTargetable(false);
  game.addExecution(new SubmarineExecution(s));
  return s;
}

/** Runs until `done` or `max` ticks; returns the ticks run. */
function runUntil(max: number, done: () => boolean): number {
  for (let t = 0; t < max; t++) {
    if (done()) return t;
    game.executeNextTick();
  }
  return max;
}

describe("ships spread out", () => {
  beforeEach(() => smallSea());

  test("warships bought together leave from different water and never stack", () => {
    me.buildUnit(UnitType.Port, game.ref(7, 4), {});
    game.addExecution(
      new ConstructionExecution(
        me,
        UnitType.Warship,
        game.ref(12, 8),
        false,
        3,
      ),
    );
    executeTicks(game, 3);
    const ships = me.units(UnitType.Warship);
    expect(ships).toHaveLength(3);
    // Each its own place in the formation, all on water.
    const stations = ships.map((s) => s.warshipState().patrolTile!);
    expect(new Set(stations).size).toBe(3);
    expect(stations[0]).toBe(game.ref(12, 8));
    for (const t of stations) expect(game.isWater(t)).toBe(true);
    // Their own random streams: never all on one tile again.
    let stacked = 0;
    for (let i = 0; i < 20; i++) {
      executeTicks(game, 10);
      if (new Set(ships.map((s) => s.tile())).size === 1) stacked++;
    }
    expect(stacked).toBe(0);
  });

  test("a fleet order fans the ships out around the spot", () => {
    const ships = [9, 10, 11].map((y) =>
      me.buildUnit(UnitType.AircraftCarrier, game.ref(9, y), {
        patrolTile: game.ref(9, y),
      }),
    );
    const spot = game.ref(12, 8);
    game.addExecution(
      new MoveWarshipExecution(
        me,
        ships.map((s) => s.id()),
        spot,
      ),
    );
    executeTicks(game, 1);
    const stations = ships.map((s) => s.warshipState().patrolTile!);
    expect(stations[0]).toBe(spot);
    expect(new Set(stations).size).toBe(3);
    for (const t of stations) expect(game.isWater(t)).toBe(true);
  });
  test("a pack hunting merchants splits up, one hunter per prey", () => {
    me.buildUnit(UnitType.Port, game.ref(7, 2), {});
    const theirPort = them.buildUnit(UnitType.Port, game.ref(7, 12), {});
    const prey = [game.ref(9, 5), game.ref(9, 14)].map((t) =>
      them.buildUnit(UnitType.TradeShip, t, {
        targetUnit: theirPort,
        lastSetSafeFromPirates: -1000,
      }),
    );
    // The first merchant is the nearest for both hunters.
    const [a] = warship(me, game.ref(15, 3));
    const [b] = warship(me, game.ref(15, 7));
    // Neither ever chases the other's prey nor sails onto its tile, and
    // both merchants are taken.
    let clashes = 0;
    for (let i = 0; i < 12; i++) {
      game.executeNextTick();
      const t = a.targetUnit();
      if (t !== undefined && t === b.targetUnit()) clashes++;
      if (a.tile() === b.tile()) clashes++;
    }
    expect(clashes).toBe(0);
    expect(prey.every((u) => u.owner() === me)).toBe(true);
  });
});

describe("carriers", () => {
  test("its fighters bomb a warship beyond the warship's guns, which then hunts the carrier", async () => {
    await openSea();
    const c = carrier(me, at(-70));
    // Two fighters up.
    executeTicks(game, 130);
    expect(me.units(UnitType.FighterJet).length).toBeGreaterThanOrEqual(2);
    // 135 tiles away: beyond a warship's 130, within the carrier's 140.
    const [w, ex] = warship(them, at(65));
    const t = runUntil(200, () => w.health() < w.maxHealth());
    expect(t).toBeLessThan(200);
    expect(c.health()).toBe(CARRIER_MAX_HEALTH);
    // Bombed from afar, it goes after the carrier.
    executeTicks(game, 20);
    if (w.isActive()) {
      expect(["contact", "patrol"]).toContain(ex.tactic());
      expect(game.euclideanDistSquared(w.tile(), c.tile())).toBeLessThan(
        135 * 135,
      );
    }
  });

  test("a carrier sinks five warships together; a fleet of sixteen sinks it, but not in a flash", async () => {
    for (const [n, carrierWins] of [
      [5, true],
      [16, false],
    ] as const) {
      await openSea();
      const c = carrier(me, at(-60));
      // Full air wing.
      executeTicks(game, 700);
      const fleet: Unit[] = [];
      for (let i = 0; i < n; i++) {
        fleet.push(warship(them, at(60 + 3 * (i % 3), i * 3))[0]);
      }
      const ids = fleet.map((w) => w.id());
      game.addExecution(new MoveWarshipExecution(them, ids, c.tile()));
      const calm = runUntil(600, () => c.health() < c.maxHealth());
      expect(calm).toBeLessThan(600);
      const fight = runUntil(
        3000,
        () => !c.isActive() || fleet.every((w) => !w.isActive()),
      );
      expect(c.isActive()).toBe(carrierWins);
      expect(fleet.some((w) => w.isActive())).toBe(!carrierWins);
      if (!carrierWins) {
        expect(fight).toBeGreaterThanOrEqual(CARRIER_SINK_SECONDS * 10 - 10);
      }
    }
  });

  test("whatever fires at it, its hull goes no faster than the limit", async () => {
    await openSea();
    const c = carrier(me, at(0));
    c.modifyHealth(-5000, them);
    expect(c.health()).toBe(CARRIER_MAX_HEALTH - CARRIER_BURST_DAMAGE);
    let ticks = 0;
    while (c.isActive() && ticks < 3000) {
      c.modifyHealth(-5000, them);
      game.executeNextTick();
      ticks++;
    }
    expect(ticks).toBeGreaterThan(CARRIER_SINK_SECONDS * 10 - 10);
    // A warship has no such luck.
    const [w] = warship(me, at(20));
    w.modifyHealth(-5000, them);
    expect(w.isActive()).toBe(false);
  });

  test("badly hit, it is out of service and goes home; repaired, it is back on station", async () => {
    await openSea();
    const c = carrier(me, at(0));
    const port = game.ref(CX - 200, CY);
    me.buildUnit(UnitType.Port, port, {});
    executeTicks(game, 200);
    expect(isCarrierInService(c)).toBe(true);
    expect(isAirBase(c)).toBe(true);
    // 60 % of its hull gone, as fast as the limit allows.
    while (c.health() > CARRIER_MAX_HEALTH * 0.4) {
      c.modifyHealth(-1000, them);
      game.executeNextTick();
    }
    executeTicks(game, 2);
    expect(c.warshipState().state).toBe("retreating");
    expect(isAirBase(c)).toBe(false);
    executeTicks(game, 160);
    // On its way to the port, faster than it cruises.
    expect(game.euclideanDistSquared(c.tile(), port)).toBeLessThan(150 * 150);
    // It stays closed until its hull is sound, not just above half.
    runUntil(3000, () => c.health() > CARRIER_MAX_HEALTH * 0.7);
    expect(isCarrierInService(c)).toBe(false);
    const repair = runUntil(3000, () => isCarrierInService(c));
    expect(repair).toBeLessThan(1200);
    runUntil(3000, () => c.tile() === at(0));
    expect(c.tile()).toBe(at(0));
  });

  test("a coastal battery wears a carrier down from afar, slowly", async () => {
    await openSea();
    const battery = them.buildUnit(UnitType.CoastalBattery, at(100), {});
    game.addExecution(new CoastalBatteryExecution(battery));
    const far = carrier(me, at(90 - CARRIER_SIEGE_RANGE));
    executeTicks(game, 300);
    expect(far.health()).toBe(CARRIER_MAX_HEALTH);
    const c = carrier(me, at(105 - CARRIER_SIEGE_RANGE));
    executeTicks(game, 300);
    const lost = CARRIER_MAX_HEALTH - c.health();
    expect(lost).toBeGreaterThan(300);
    expect(lost).toBeLessThan(1000);
  });

  test("people are told, once, that a hostile carrier can reach their coast", async () => {
    await smallSea();
    const said = vi.spyOn(game, "displayMessage");
    const told = () =>
      said.mock.calls.filter(
        ([key]) => key === "events_display.enemy_carrier_near",
      );
    carrier(me, game.ref(12, 8));
    executeTicks(game, 200);
    expect(told()).toHaveLength(1);
    expect(told()[0][2]).toBe(them.id());
  });

  test("its fighters capture a hostile cargo plane flying past, which lands on the carrier for its gold", async () => {
    await smallSea([
      new PlayerInfo("third", PlayerType.Human, null, "third_id"),
    ]);
    const third = game.player("third_id");
    third.conquer(game.ref(1, 15));
    carrier(me, game.ref(11, 8));
    executeTicks(game, 10);
    expect(me.units(UnitType.FighterJet)).toHaveLength(1);

    const theirs = them.buildUnit(UnitType.Airport, game.ref(1, 1), {});
    const thirds = third.buildUnit(UnitType.Airport, game.ref(1, 15), {});
    game.addExecution(new CargoPlaneExecution(them, theirs, thirds));
    executeTicks(game, 2);
    const [passing] = them.units(UnitType.CargoPlane);
    const thirdGold = third.gold();
    runUntil(60, () => passing.owner() === me);
    expect(passing.owner()).toBe(me);
    runUntil(60, () => !passing.isActive());
    expect(passing.isActive()).toBe(false);
    // Only its captor is paid.
    expect(third.tradeGold()).toBe(0n);
    expect(them.tradeGold()).toBe(0n);
    expect(third.gold()).toBe(thirdGold);
    expect(me.piracyGold()).toBeGreaterThan(0n);
  });

  test("a captured cargo plane is lost with the last air base of its captor", async () => {
    await smallSea([
      new PlayerInfo("third", PlayerType.Human, null, "third_id"),
    ]);
    const third = game.player("third_id");
    third.conquer(game.ref(1, 15));
    const theirs = them.buildUnit(UnitType.Airport, game.ref(1, 1), {});
    const thirds = third.buildUnit(UnitType.Airport, game.ref(1, 15), {});
    game.addExecution(new CargoPlaneExecution(them, theirs, thirds));
    executeTicks(game, 2);
    const [plane] = them.units(UnitType.CargoPlane);
    me.captureUnit(plane);
    executeTicks(game, 1);
    expect(plane.isActive()).toBe(false);
    expect(me.piracyGold()).toBe(0n);
  });

  test("its fighters let a cargo plane coming to trade with us land", async () => {
    await smallSea();
    carrier(me, game.ref(11, 8));
    executeTicks(game, 10);
    const theirs = them.buildUnit(UnitType.Airport, game.ref(1, 1), {});
    const mine = me.buildUnit(UnitType.Airport, game.ref(2, 6), {});
    game.addExecution(new CargoPlaneExecution(them, theirs, mine));
    executeTicks(game, 2);
    const [trading] = them.units(UnitType.CargoPlane);
    runUntil(60, () => !trading.isActive());
    // It landed and paid us both.
    expect(me.tradeGold()).toBeGreaterThan(0n);
    expect(them.tradeGold()).toBeGreaterThan(0n);
    expect(me.piracyGold()).toBe(0n);
  });

  test("it repairs its warships around it, even with no port", async () => {
    await smallSea();
    carrier(me, game.ref(12, 4));
    const [w] = warship(me, game.ref(12, 8));
    executeTicks(game, 1);
    w.modifyHealth(-200);
    const before = w.health();
    executeTicks(game, 10);
    expect(w.health()).toBeGreaterThanOrEqual(
      before + 9 * CARRIER_REPAIR_PER_TICK,
    );
  });

  test("its side's trade ships near it can't be captured", async () => {
    await smallSea();
    const myPort = me.buildUnit(UnitType.Port, game.ref(7, 2), {});
    const myOtherPort = me.buildUnit(UnitType.Port, game.ref(7, 6), {});
    them.buildUnit(UnitType.Port, game.ref(7, 14), {});
    const [pirate] = warship(them, game.ref(10, 10));
    executeTicks(game, 1);
    carrier(me, game.ref(13, 4));
    game.addExecution(new TradeShipExecution(me, myPort, myOtherPort));
    executeTicks(game, 20);
    expect(pirate.targetUnit()?.type()).not.toBe(UnitType.TradeShip);
    expect(them.units(UnitType.TradeShip)).toHaveLength(0);
  });

  test("a badly damaged warship far from port repairs alongside its carrier", async () => {
    await openSea();
    // Past the start, when retreats are allowed.
    executeTicks(game, 60);
    const c = carrier(me, at(-40));
    const [w, ex] = warship(me, at(20));
    executeTicks(game, 1);
    w.modifyHealth(-500);
    executeTicks(game, 2);
    expect(ex.tactic()).toBe("carrierRepair");
    runUntil(120, () => game.euclideanDistSquared(w.tile(), c.tile()) <= 36);
    expect(game.euclideanDistSquared(w.tile(), c.tile())).toBeLessThanOrEqual(
      36,
    );
    runUntil(400, () => w.health() >= w.maxHealth());
    expect(w.health()).toBe(w.maxHealth());
    executeTicks(game, 2);
    expect(ex.tactic()).not.toBe("carrierRepair");
  });
});

describe("submarines", () => {
  test("one submarine is driven off by a carrier, two together sink it; with a warship escort, the submarine sinks", async () => {
    for (const n of [1, 2]) {
      await openSea();
      const c = carrier(them, at(0));
      executeTicks(game, 600);
      const pack: Unit[] = [];
      for (let i = 0; i < n; i++) pack.push(submarine(me, at(-50, i * 4)));
      runUntil(3000, () => pack.every((s) => !s.isActive()) || !c.isActive());
      expect(c.isActive()).toBe(n === 1);
      expect(pack.some((s) => s.isActive())).toBe(n === 2);
      if (n === 1) expect(c.health()).toBeLessThan(CARRIER_MAX_HEALTH * 0.7);
    }

    await openSea();
    const sub2 = submarine(me, at(-50));
    const c2 = carrier(them, at(0));
    warship(them, at(-5));
    runUntil(1500, () => !sub2.isActive() || !c2.isActive());
    expect(sub2.isActive()).toBe(false);
    expect(c2.isActive()).toBe(true);
  });

  test("it torpedoes a landing boat in range and dives away from a warship", async () => {
    await openSea();
    const sub = submarine(me, at(0));
    const boat = them.buildUnit(UnitType.TransportShip, at(12), {
      troops: 1000,
      targetTile: at(12),
    });
    runUntil(80, () => !boat.isActive());
    expect(boat.isActive()).toBe(false);

    const [hunter] = warship(them, at(0, 25));
    executeTicks(game, 6);
    const d0 = game.euclideanDistSquared(sub.tile(), hunter.tile());
    executeTicks(game, 40);
    // Well away from its station, out of the warship's way.
    expect(game.euclideanDistSquared(sub.tile(), at(0))).toBeGreaterThan(
      10 * 10,
    );
    expect(game.euclideanDistSquared(sub.tile(), at(0, 25))).toBeGreaterThan(
      d0,
    );
  });
});

describe("warship tactics", () => {
  beforeEach(() => openSea());

  test("sister ships fire at the same target and come to help", async () => {
    const [a] = warship(me, at(-120));
    const [b] = warship(me, at(-121, 3));
    const [helper, helperEx] = warship(me, at(-150, 5));
    const [e1] = warship(them, at(0));
    warship(them, at(0, 20));
    executeTicks(game, 12);
    expect(a.targetUnit()).toBeDefined();
    expect(b.targetUnit()).toBe(a.targetUnit());
    // The third was out of range: it sails in to join.
    expect(["contact", "patrol"]).toContain(helperEx.tactic());
    expect(game.euclideanDistSquared(helper.tile(), e1.tile())).toBeLessThan(
      150 * 150,
    );
  });

  test("an outnumbered warship falls back on its squadron", async () => {
    const [lone, ex] = warship(me, at(-40));
    warship(me, at(-100));
    for (let i = 0; i < 3; i++) warship(them, at(60, i * 4));
    runUntil(20, () => ex.tactic() === "regroup");
    expect(ex.tactic()).toBe("regroup");
    const d0 = game.euclideanDistSquared(lone.tile(), at(-100));
    executeTicks(game, 10);
    expect(game.euclideanDistSquared(lone.tile(), at(-100))).toBeLessThan(d0);
  });

  test("an idle warship escorts its side's landing boat", async () => {
    const [w, ex] = warship(me, at(0));
    const boat = me.buildUnit(UnitType.TransportShip, at(30, 10), {
      troops: 1000,
      targetTile: at(30, 10),
    });
    runUntil(60, () => game.euclideanDistSquared(w.tile(), boat.tile()) <= 16);
    expect(ex.tactic()).toBe("escort");
    expect(
      game.euclideanDistSquared(w.tile(), boat.tile()),
    ).toBeLessThanOrEqual(16);
  });
});
