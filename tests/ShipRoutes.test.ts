import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { CARRIER_MAX_HEALTH } from "@sovnation/engine-lib/game/Balance";
import { COASTAL_STRIP_WIDTH } from "@sovnation/engine-lib/game/CoastalBattery";
import { GameMapImpl } from "@sovnation/engine-lib/game/GameMapImpl";
import { AircraftCarrierExecution } from "@sovnation/engine/execution/air/AircraftCarrierExecution";
import { Flight } from "@sovnation/engine/execution/air/AirRules";
import { FighterJetExecution } from "@sovnation/engine/execution/air/FighterJetExecution";
import { CoastalBatteryExecution } from "@sovnation/engine/execution/CoastalBatteryExecution";
import { MoveWarshipExecution } from "@sovnation/engine/execution/MoveWarshipExecution";
import { SubmarineExecution } from "@sovnation/engine/execution/SubmarineExecution";
import {
  berthAt,
  isNarrowWater,
  roadsteadOff,
  steadiestCourse,
} from "@sovnation/engine/execution/utils/Seamanship";
import { WarshipExecution } from "@sovnation/engine/execution/WarshipExecution";
import { underCoastalGuns } from "@sovnation/engine/game/CoastalToll";
import { Game, Player, Unit } from "@sovnation/engine/game/Game";
import { PathFinding } from "@sovnation/engine/pathfinding/PathFinder";
import { OpenWaterTransformer } from "@sovnation/engine/pathfinding/transformers/OpenWaterTransformer";
import { holdCoast } from "./util/Coast";
import { setup } from "./util/Setup";
import { roundTrip } from "./util/Snapshot";
import { declareWar, executeTicks } from "./util/utils";

/**
 * SovNation: how ships and planes move, on the test world map. They used to
 * sail over the land beside rivers and straits, dance on the spot behind a
 * cape, zigzag on patrol, lie ashore in port, and go back and forth between
 * their port and a coast that fires at them.
 */
let game: Game;
let me: Player;
let them: Player;

beforeEach(async () => {
  game = await setup("world", { infiniteGold: true, instantBuild: true }, [
    new PlayerInfo("me", PlayerType.Human, null, "me_id"),
    new PlayerInfo("them", PlayerType.Human, null, "them_id"),
  ]);
  me = game.player("me_id");
  them = game.player("them_id");
});

const at = (x: number, y: number) => game.ref(x, y);

/** The shore tile (of land) closest to a spot. */
function shoreNear(x: number, y: number): TileRef {
  let best = -1;
  let bestD = Infinity;
  for (let dy = -12; dy <= 12; dy++) {
    for (let dx = -12; dx <= 12; dx++) {
      const t = at(x + dx, y + dy);
      if (!game.isLand(t) || !game.isShore(t)) continue;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        best = t;
        bestD = d;
      }
    }
  }
  expect(best).toBeGreaterThan(0);
  return best;
}

function warship(p: Player, tile: TileRef): Unit {
  const w = p.buildUnit(UnitType.Warship, tile, { patrolTile: tile });
  game.addExecution(new WarshipExecution(w));
  return w;
}

/** Digs a river three tiles wide through the Sahara, its bank at `bank`. */
function dig(from: number, to: number, bank: (x: number) => number) {
  const river: TileRef[] = [];
  for (let x = from; x < to; x++) {
    for (let k = 0; k < 3; k++) river.push(at(x, bank(x) + k));
  }
  expect(river.every((t) => game.isLand(t))).toBe(true);
  game.setTerrain(
    river,
    river.map(() => 5),
  );
  game.endTerrainEdit();
  executeTicks(game, 30);
}

/** The route followed for `ticks`, one tile each time it moves. */
function sail(unit: Unit, ticks: number, done = () => false): TileRef[] {
  const wake = [unit.tile()];
  for (let i = 0; i < ticks && unit.isActive() && !done(); i++) {
    game.executeNextTick();
    if (unit.tile() !== wake[wake.length - 1]) wake.push(unit.tile());
  }
  return wake;
}

/** Times it went straight back to the tile it had just left. */
function stepsBack(wake: TileRef[]): number {
  let n = 0;
  for (let i = 2; i < wake.length; i++) if (wake[i] === wake[i - 2]) n++;
  return n;
}

/** Half-turns: more than 135 degrees within a dozen tiles. */
function halfTurns(wake: TileRef[]): number {
  let n = 0;
  for (let i = 6; i + 6 < wake.length; i++) {
    const ax = game.x(wake[i]) - game.x(wake[i - 6]);
    const ay = game.y(wake[i]) - game.y(wake[i - 6]);
    const bx = game.x(wake[i + 6]) - game.x(wake[i]);
    const by = game.y(wake[i + 6]) - game.y(wake[i]);
    const m = Math.sqrt((ax * ax + ay * ay) * (bx * bx + by * by));
    if (m === 0 || (ax * bx + ay * by) / m < -0.7) {
      n++;
      i += 6;
    }
  }
  return n;
}

describe("routes over water", () => {
  test("around the Mediterranean, no route touches land between its two ports", () => {
    const ports = [
      [888, 293], // Gibraltar, west
      [935, 273], // Valencia
      [975, 246], // Genoa
      [983, 262], // Sardinia, west coast
      [990, 270], // Sardinia, east coast
      [1006, 236], // Venice, up the Adriatic
      [1020, 287], // Sicily
      [1000, 303], // Tunisia
      [1067, 285], // Greece
      [1096, 317], // Egypt
      [1108, 235], // the Black Sea, through the straits
    ].map(([x, y]) => shoreNear(x, y));
    const water = PathFinding.Water(game);
    let checked = 0;
    for (const from of ports) {
      for (const to of ports) {
        if (from === to) continue;
        const route = water.findPath(from, to);
        expect(route).not.toBeNull();
        expect(route![0]).toBe(from);
        expect(route![route!.length - 1]).toBe(to);
        for (let i = 1; i < route!.length; i++) {
          expect(game.manhattanDist(route![i - 1], route![i])).toBe(1);
          if (i < route!.length - 1) {
            expect(game.isWater(route![i])).toBe(true);
          }
        }
        checked++;
      }
    }
    expect(checked).toBe(110);
  });

  test("across open water a ship holds one straight course", () => {
    const from = at(620, 300);
    const to = at(800, 370);
    const route = PathFinding.Water(game).findPath(from, to)!;
    expect(route).toHaveLength(180 + 70 + 1);
    for (const tile of route) {
      const x = game.x(tile) - 620;
      const y = game.y(tile) - 300;
      expect(Math.abs(y - (x * 70) / 180)).toBeLessThanOrEqual(1);
    }
  });

  test("where a river is broken, it goes from pond to pond", () => {
    // Two seas 40 tiles apart, and between them a string of ponds that the
    // half-size map takes for a river.
    const width = 80;
    const rows = Array.from({ length: 20 }, (_, y) =>
      Array.from({ length: width }, (_, x) => {
        if (x < 20 || x >= 60) return "~";
        return y === 11 && x % 9 !== 0 ? "~" : ".";
      }).join(""),
    );
    const terrain = Uint8Array.from(rows.join(""), (c) =>
      c === "~" ? 5 : 0x80,
    );
    const map = new GameMapImpl(width, rows.length, terrain, 0);
    const straight = Array.from({ length: 61 }, (_, i) => map.ref(10 + i, 10));
    const pf = new OpenWaterTransformer({ findPath: () => straight }, map);
    const route = pf.findPath(straight[0], straight[60])!;
    const ashore = route.filter((t) => map.isLand(t));
    // Only the banks between two ponds: x 27, 36, 45 and 54.
    expect(ashore.map((t) => map.x(t))).toEqual([27, 36, 45, 54]);
    for (let i = 1; i < route.length; i++) {
      expect(map.manhattanDist(route[i - 1], route[i])).toBe(1);
    }
  });

  test("the same route comes out every time, whoever asked for another before", () => {
    const from = shoreNear(888, 293);
    const to = shoreNear(1108, 235);
    const first = PathFinding.Water(game).findPath(from, to);
    PathFinding.Water(game).findPath(
      shoreNear(1096, 317),
      shoreNear(1006, 236),
    );
    expect(PathFinding.Water(game).findPath(from, to)).toEqual(first);
  });
});

describe("warships hold their course", () => {
  test("round an island to its carrier, without going back and forth", () => {
    executeTicks(game, 60);
    // Sardinia lies between them.
    const c = me.buildUnit(UnitType.AircraftCarrier, at(998, 266), {
      patrolTile: at(998, 266),
    });
    const w = warship(me, at(970, 266));
    executeTicks(game, 1);
    w.modifyHealth(-500);
    const wake = sail(
      w,
      400,
      () => game.euclideanDistSquared(w.tile(), c.tile()) <= 36,
    );
    expect(game.euclideanDistSquared(w.tile(), c.tile())).toBeLessThanOrEqual(
      36,
    );
    expect(stepsBack(wake)).toBe(0);
    expect(wake.every((t) => game.isWater(t))).toBe(true);
    expect(wake.length).toBeLessThan(130);
  });

  test("on patrol it goes round its station, and hardly ever turns back", () => {
    const station = at(720, 340);
    const w = warship(me, station);
    const wake = sail(w, 3000);
    expect(wake.length).toBeGreaterThan(2300);
    expect(stepsBack(wake)).toBe(0);
    expect(halfTurns(wake)).toBeLessThanOrEqual(2);
    const reach = game.config().warshipPatrolRange() / 2 + 2;
    for (const t of wake) {
      expect(game.euclideanDistSquared(t, station)).toBeLessThanOrEqual(
        reach * reach,
      );
    }
    // On every side of it, not in one corner.
    const sides = new Set(
      wake.map(
        (t) => `${game.x(t) > 720 ? "e" : "w"}${game.y(t) > 340 ? "s" : "n"}`,
      ),
    );
    expect(sides.size).toBe(4);
  });

  test("sent somewhere, it goes to that very spot; several lie around it", () => {
    const spot = at(760, 340);
    const fleet = [0, 4, 8].map((d) => warship(me, at(700, 336 + d)));
    executeTicks(game, 2);
    game.addExecution(
      new MoveWarshipExecution(me, [fleet[0].id()], spot),
      new MoveWarshipExecution(me, [fleet[1].id()], spot),
      new MoveWarshipExecution(me, [fleet[2].id()], spot),
    );
    const closest = fleet.map(() => Infinity);
    for (let i = 0; i < 90; i++) {
      game.executeNextTick();
      fleet.forEach((w, k) => {
        closest[k] = Math.min(closest[k], game.manhattanDist(w.tile(), spot));
      });
    }
    expect(Math.min(...closest)).toBe(0);
    for (const d of closest) expect(d).toBeLessThanOrEqual(16);
  });

  test("its way round the guns goes on the same after a save", async () => {
    executeTicks(game, 60);
    armTheStrait();
    armTheCoast();
    me.buildUnit(UnitType.Port, shoreNear(1000, 303), {});
    me.buildUnit(UnitType.Port, shoreNear(868, 330), {});
    const fleet = [at(862, 270), at(885, 291), at(925, 288)].map((t) =>
      warship(me, t),
    );
    executeTicks(game, 1);
    for (const w of fleet) w.modifyHealth(-350);
    // On their way to a port, or with none they can reach.
    executeTicks(game, 25);
    const { restored } = await roundTrip(game, "world");
    const twins = fleet.map((w) =>
      restored
        .player("me_id")
        .units(UnitType.Warship)
        .find((u) => u.id() === w.id())!,
    );
    for (let i = 0; i < 500; i++) {
      game.executeNextTick();
      restored.executeNextTick();
      twins.forEach((twin, k) => {
        expect(twin.tile()).toBe(fleet[k].tile());
        expect(twin.health()).toBe(fleet[k].health());
      });
    }
  });

  test("on a river it goes up and down along the banks, near its station", () => {
    // A river two tiles wide, dug through the Sahara.
    const river: TileRef[] = [];
    for (let x = 900; x < 1040; x++) river.push(at(x, 360), at(x, 361));
    expect(river.every((t) => game.isLand(t))).toBe(true);
    game.setTerrain(
      river,
      river.map(() => 5),
    );
    game.endTerrainEdit();
    executeTicks(game, 30);
    const station = at(970, 360);
    expect(isNarrowWater(game, station)).toBe(true);
    expect(isNarrowWater(game, at(720, 340))).toBe(false);

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const w = warship(me, station);
    const wake = sail(w, 600);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
    expect(wake.length).toBeGreaterThan(300);
    for (const t of wake) expect(nearby(t, station, 52)).toBe(true);
  });

  test("on a winding river it goes from one end of its beat to the other", () => {
    // It bends every ten tiles: no straight way to anywhere.
    const bank = (x: number) => 380 + 2 * Math.abs(((x - 900) % 20) - 10);
    dig(945, 995, bank);
    const station = at(970, bank(970) + 1);
    expect(isNarrowWater(game, station)).toBe(true);
    const w = warship(me, station);
    const wake = sail(w, 1200);
    // How far it sails between two turns, upstream or downstream.
    let turns = 0;
    let end = game.x(wake[0]);
    let heading = 0;
    for (const x of wake.map((t) => game.x(t))) {
      if ((x - end) * heading >= 0) {
        if (x !== end) heading = Math.sign(x - end);
        end = x;
      } else if (Math.abs(x - end) > 3) {
        turns++;
        heading = -heading;
        end = x;
      }
    }
    expect(wake.length).toBeGreaterThan(750);
    expect(turns).toBeLessThan(12);
  });

  test("a river guarded on both sides leaves it a beat, kept without haste", () => {
    dig(945, 995, () => 390);
    const guns = [945, 995].map((x) => {
      const bank = at(x, 388);
      them.conquer(bank);
      holdCoast(game, them, bank, 6);
      const b = them.buildUnit(UnitType.CoastalBattery, bank, {});
      game.addExecution(new CoastalBatteryExecution(b));
      return b;
    });
    executeTicks(game, 3);
    const w = warship(me, at(970, 391));
    const hull = w.health();
    const wake = sail(w, 1200);
    expect(guns.every((b) => b.isActive())).toBe(true);
    expect(wake.some((t) => underCoastalGuns(game, me, t))).toBe(false);
    expect(w.health()).toBe(hull);
    // It sails most of the time, with a halt at each end.
    expect(wake.length).toBeGreaterThan(600);
    expect(wake.length).toBeLessThan(1100);
  });

  test("sent to a bank, or saved there, it lies in the water beside it", () => {
    const bank = shoreNear(884, 262);
    const w = warship(me, at(860, 262));
    game.addExecution(new MoveWarshipExecution(me, [w.id()], bank));
    sail(w, 80);
    const station = w.warshipState().patrolTile!;
    expect(game.isWater(station)).toBe(true);
    expect(nearby(station, bank, 6)).toBe(true);
    // As a save from before had it.
    const old = warship(me, at(860, 270));
    old.updateWarshipState({ patrolTile: bank });
    const under = new SubmarineExecution(
      me.buildUnit(UnitType.Submarine, at(860, 275), { patrolTile: bank }),
    );
    game.addExecution(under);
    for (const t of sail(old, 200)) expect(game.isWater(t)).toBe(true);
    for (const s of [old, ...me.units(UnitType.Submarine)]) {
      expect(game.isWater(s.warshipState().patrolTile!)).toBe(true);
      expect(game.isWater(s.tile())).toBe(true);
    }
  });

  test("its patrol goes on the same after a save", async () => {
    const w = warship(me, at(720, 340));
    executeTicks(game, 180);
    const { restored } = await roundTrip(game, "world");
    const twin = restored
      .player("me_id")
      .units(UnitType.Warship)
      .find((u) => u.id() === w.id())!;
    expect(twin.tile()).toBe(w.tile());
    for (let i = 0; i < 400; i++) {
      game.executeNextTick();
      restored.executeNextTick();
      expect(twin.tile()).toBe(w.tile());
    }
  });
});

describe("in port", () => {
  test("ships mend in the port's water, side by side, never ashore", () => {
    executeTicks(game, 60);
    const port = me.buildUnit(UnitType.Port, shoreNear(872, 270), {});
    const fleet = [0, 5, 10].map((d) => warship(me, at(840, 262 + d)));
    executeTicks(game, 1);
    for (const w of fleet) w.modifyHealth(-600);
    executeTicks(game, 120);
    const berths = fleet.map((w) => w.tile());
    expect(new Set(berths).size).toBe(3);
    for (const t of berths) {
      expect(game.isWater(t)).toBe(true);
      // Hulls 14 tiles long: a berth each, clear of the others.
      expect(nearby(t, port.tile(), 24)).toBe(true);
    }
  });

  test("a carrier lies in open water off its port", () => {
    const port = me.buildUnit(UnitType.Port, shoreNear(872, 270), {});
    const c = me.buildUnit(UnitType.AircraftCarrier, at(840, 270), {
      patrolTile: at(840, 270),
    });
    game.addExecution(new AircraftCarrierExecution(c));
    executeTicks(game, 160);
    while (c.health() > CARRIER_MAX_HEALTH * 0.4) {
      c.modifyHealth(-1000, them);
      game.executeNextTick();
    }
    const wake = sail(c, 200);
    expect(wake.every((t) => game.isWater(t))).toBe(true);
    expect(game.manhattanDist(c.tile(), port.tile())).toBeLessThanOrEqual(18);
    expect(game.isShoreline(c.tile())).toBe(false);
  });

  test("berths and roadsteads: always the same place, in water", () => {
    const port = shoreNear(872, 270);
    const sea = game.getWaterComponent(at(840, 270));
    const berths = [1, 2, 3, 4].map((id) => berthAt(game, port, sea, id, 3));
    expect(berths.map((b) => game.isWater(b))).toEqual([
      true,
      true,
      true,
      true,
    ]);
    expect(berthAt(game, port, sea, 2, 3)).toBe(berths[1]);
    const road = roadsteadOff(game, port, sea, 9);
    expect(game.isWater(road)).toBe(true);
    expect(game.magnitude(road)).toBeGreaterThanOrEqual(3);
    expect(roadsteadOff(game, port, sea, 9)).toBe(road);
  });
});

/** `them` hold the coast of Portugal, with a battery that defends it. */
function armTheCoast() {
  const gun = shoreNear(882, 270);
  holdCoast(game, them, gun);
  const battery = them.buildUnit(UnitType.CoastalBattery, gun, {});
  game.addExecution(new CoastalBatteryExecution(battery));
  game.executeNextTick();
}

const clearOfGuns = (tile: TileRef) => !underCoastalGuns(game, me, tile);

/** Gibraltar, a battery of `them` on each shore, of which they hold `range`. */
function armTheStrait(range?: number) {
  for (const [x, y] of [
    [901, 290],
    [903, 293],
  ]) {
    const gun = at(x, y);
    expect(game.isLand(gun)).toBe(true);
    holdCoast(game, them, gun, range);
    const battery = them.buildUnit(UnitType.CoastalBattery, gun, {});
    game.addExecution(new CoastalBatteryExecution(battery));
  }
  game.executeNextTick();
}
const west = () => at(850, 291);
const east = () => at(960, 272);
const nearby = (a: TileRef, b: TileRef, d: number) =>
  game.euclideanDistSquared(a, b) <= d * d;

describe("under a coastal battery's guns", () => {
  test("beside the strip, a ship on patrol is not held there", () => {
    executeTicks(game, 60);
    armTheCoast();
    // Two tiles out of it.
    let x = 882;
    while (!clearOfGuns(at(x, 270)) || game.isLand(at(x, 270))) x--;
    const w = warship(me, at(x - 1, 270));
    expect(underCoastalGuns(game, me, w.tile(), 4)).toBe(true);
    executeTicks(game, 1);
    w.setTargetTile(undefined);
    const wake = sail(w, 300);
    expect(wake.length).toBeGreaterThan(220);
    expect(wake.every(clearOfGuns)).toBe(true);
    expect(w.health()).toBe(w.maxHealth());
  });

  test("through a guarded strait it goes out the other side, a port behind it or not", () => {
    executeTicks(game, 60);
    me.buildUnit(UnitType.Port, shoreNear(868, 330), {});
    armTheStrait();
    const w = warship(me, west());
    executeTicks(game, 60);
    game.addExecution(new MoveWarshipExecution(me, [w.id()], east()));
    sail(w, 300, () => w.tile() === east());
    expect(w.tile()).toBe(east());
    // Hurt, but it doesn't go back through those guns to mend.
    expect(w.health()).toBeLessThan(w.maxHealth());
    w.modifyHealth(550 - w.health());
    for (let i = 0; i < 300; i++) {
      game.executeNextTick();
      expect(w.warshipState().state).toBe("patrolling");
      expect(clearOfGuns(w.tile())).toBe(true);
    }
    expect(nearby(w.tile(), east(), 80)).toBe(true);
    // A port on that side is what it waited for.
    w.modifyHealth(450 - w.health());
    me.buildUnit(UnitType.Port, shoreNear(1000, 303), {});
    sail(w, 200, () => w.warshipState().state === "docked");
    expect(w.warshipState().state).toBe("docked");
    expect(w.warshipState().patrolTile).toBe(east());
  });

  test("cut off from its station, it goes back there once mended", () => {
    executeTicks(game, 60);
    armTheStrait();
    for (let i = 0; i < 4; i++) {
      const w = warship(me, west());
      executeTicks(game, 1);
      w.updateWarshipState({ patrolTile: at(960 + i, 272) });
      executeTicks(game, 1);
      // As after repairs: no course laid.
      w.setTargetTile(undefined);
      sail(w, 300, () => nearby(w.tile(), east(), 30));
      expect(nearby(w.tile(), east(), 30)).toBe(true);
      w.delete(false);
    }
  });

  test.each([
    ["the whole coast", undefined],
    ["12 tiles of it", 12],
    ["8 tiles of it", 8],
  ])(
    "near its station but on the wrong side of a strait, %s held, it isn't stuck there",
    (_, held) => {
      executeTicks(game, 60);
      armTheStrait(held);
      for (const x of [865, 875, 885]) {
        const w = warship(me, at(x, 291));
        executeTicks(game, 1);
        const station = at(945, 272);
        w.updateWarshipState({ patrolTile: station });
        executeTicks(game, 1);
        w.setTargetTile(undefined);
        sail(w, 400, () => nearby(w.tile(), station, 12));
        expect(nearby(w.tile(), station, 12)).toBe(true);
        w.delete(false);
      }
    },
  );

  /** A ship west of the strait, sent to the other side in that shape. */
  function sentAcross(p: Player, hull: number): Unit {
    const w = p.buildUnit(UnitType.Warship, west(), { patrolTile: east() });
    w.modifyHealth(hull - w.health());
    game.addExecution(new WarshipExecution(w));
    return w;
  }

  function nation(): Player {
    game.addPlayer(new PlayerInfo("ai", PlayerType.Nation, null, "ai_id"));
    return game.player("ai_id");
  }

  test("guns that would sink it, or nearly, keep it on its side", () => {
    executeTicks(game, 60);
    armTheStrait();
    const w = sentAcross(nation(), 600);
    const wake = sail(w, 400);
    expect(wake.every(clearOfGuns)).toBe(true);
    expect(w.health()).toBeGreaterThanOrEqual(600);
    expect(nearby(w.warshipState().patrolTile!, west(), 5)).toBe(true);
    // It guards those waters meanwhile.
    expect(wake.length).toBeGreaterThan(300);
    w.delete(false);

    const sound = sentAcross(game.player("ai_id"), 1000);
    sail(sound, 300, () => nearby(sound.tile(), east(), 12));
    expect(nearby(sound.tile(), east(), 12)).toBe(true);
  });

  test("its owner is told so, and may send it all the same", () => {
    executeTicks(game, 60);
    armTheStrait();
    const w = sentAcross(me, 600);
    let told = 0;
    for (let i = 0; i < 20; i++) {
      told += (
        game.executeNextTick()[GameUpdateType.DisplayEvent] ?? []
      ).filter((e) => e.message === "events_display.warship_kept_back").length;
    }
    expect(told).toBe(1);
    game.addExecution(new MoveWarshipExecution(me, [w.id()], east()));
    sail(w, 300, () => nearby(w.tile(), east(), 12));
    expect(nearby(w.tile(), east(), 12)).toBe(true);
    expect(w.health()).toBeLessThan(500);
  });

  test("guns that come up on its way stop it in time", () => {
    executeTicks(game, 60);
    const w = sentAcross(nation(), 250);
    executeTicks(game, 8);
    armTheStrait();
    const wake = sail(w, 400);
    expect(game.x(wake[0])).toBeLessThan(880);
    expect(wake.every(clearOfGuns)).toBe(true);
    expect(w.health()).toBeGreaterThanOrEqual(250);
  });

  test("its station under guns, it looks in there, then keeps to the water beside", () => {
    executeTicks(game, 60);
    armTheCoast();
    const post = at(879, 270);
    const w = warship(me, at(850, 270));
    executeTicks(game, 1);
    game.addExecution(new MoveWarshipExecution(me, [w.id()], post));
    sail(w, 100, () => nearby(w.tile(), post, 5));
    expect(nearby(w.tile(), post, 5)).toBe(true);
    const hull = () => w.health();
    sail(w, 40);
    const left = hull();
    expect(left).toBeGreaterThanOrEqual(600);
    const wake = sail(w, 600);
    expect(hull()).toBeGreaterThanOrEqual(left);
    expect(wake.length).toBeGreaterThan(400);
  });

  test("it mends in a farther port rather than run the guns to the nearest", () => {
    executeTicks(game, 60);
    armTheStrait();
    // Just behind the strait, and far down the coast of Africa.
    me.buildUnit(UnitType.Port, shoreNear(938, 287), {});
    const south = me.buildUnit(UnitType.Port, shoreNear(845, 350), {});
    const w = warship(me, at(885, 291));
    executeTicks(game, 1);
    w.modifyHealth(-400);
    sail(w, 400, () => w.warshipState().state === "docked");
    expect(w.warshipState().state).toBe("docked");
    expect(nearby(w.tile(), south.tile(), 24)).toBe(true);
    expect(w.health()).toBeGreaterThanOrEqual(600);
  });

  test("hurt by something else, it keeps a station that no gun reaches", () => {
    executeTicks(game, 60);
    armTheCoast();
    me.buildUnit(UnitType.Port, shoreNear(868, 330), {});
    let x = 882;
    while (!clearOfGuns(at(x, 270)) || game.isLand(at(x, 270))) x--;
    const post = at(x - 8, 270);
    const w = warship(me, post);
    executeTicks(game, 1);
    w.modifyHealth(-400);
    sail(w, 600, () => w.health() >= w.maxHealth());
    expect(w.health()).toBe(w.maxHealth());
    expect(w.warshipState().patrolTile).toBe(post);
  });

  test("carriers and submarines skirt the strip too", () => {
    executeTicks(game, 60);
    armTheCoast();
    const from = at(878, 225);
    const to = at(879, 312);
    const c = me.buildUnit(UnitType.AircraftCarrier, from, { patrolTile: to });
    game.addExecution(new AircraftCarrierExecution(c));
    const s = me.buildUnit(UnitType.Submarine, from, { patrolTile: to });
    game.addExecution(new SubmarineExecution(s));
    for (let i = 0; i < 400; i++) {
      game.executeNextTick();
      expect(clearOfGuns(c.tile())).toBe(true);
      expect(clearOfGuns(s.tile())).toBe(true);
    }
    expect(nearby(c.tile(), to, 4)).toBe(true);
    expect(nearby(s.tile(), to, 24)).toBe(true);
  });

  /** The post kept after having been driven back from `post`. */
  function expectPostNear(station: TileRef, post: TileRef) {
    expect(game.isWater(station)).toBe(true);
    expect(clearOfGuns(station)).toBe(true);
    expect(nearby(station, post, 30)).toBe(true);
  }

  test("a carrier sunk to half its hull under guns holds its post further out, for good", () => {
    executeTicks(game, 60);
    armTheCoast();
    me.buildUnit(UnitType.Port, shoreNear(868, 330), {});
    const post = at(879, 270);
    const c = me.buildUnit(UnitType.AircraftCarrier, post, {
      patrolTile: post,
    });
    game.addExecution(new AircraftCarrierExecution(c));
    executeTicks(game, 160);
    c.modifyHealth(-Math.floor(c.health() - CARRIER_MAX_HEALTH * 0.45));
    let told = 0;
    for (let i = 0; i < 3000; i++) {
      const updates = game.executeNextTick();
      told += (updates[GameUpdateType.DisplayEvent] ?? []).filter(
        (e) => e.message === "events_display.carrier_driven_back",
      ).length;
    }
    expect(told).toBe(1);
    expect(c.health()).toBe(c.maxHealth());
    expect(c.tile()).toBe(c.warshipState().patrolTile);
    expectPostNear(c.tile(), post);
  });

  test("driven back once, a ship holds its post further out instead of going back for ever", () => {
    // Past the start, when retreats are allowed.
    executeTicks(game, 60);
    armTheCoast();
    // Beyond its guns, far down the coast of Africa.
    me.buildUnit(UnitType.Port, shoreNear(868, 330), {});
    const post = at(879, 270);
    expect(clearOfGuns(post)).toBe(false);
    const w = warship(me, post);
    executeTicks(game, 1);
    // Hurt enough for one shell to drive it back.
    w.modifyHealth(-200);
    let told = 0;
    let trips = 0;
    let before = "patrolling";
    for (let i = 0; i < 3000 && w.isActive(); i++) {
      const updates = game.executeNextTick();
      told += (updates[GameUpdateType.DisplayEvent] ?? []).filter(
        (e) => e.message === "events_display.warship_driven_back",
      ).length;
      const state = w.warshipState().state;
      if (before === "patrolling" && state !== "patrolling") trips++;
      before = state;
    }
    expect(w.isActive()).toBe(true);
    expect(trips).toBe(1);
    expect(told).toBe(1);
    expect(w.health()).toBe(w.maxHealth());
    expectPostNear(w.warshipState().patrolTile!, post);
  });
});

describe("ports and merchants under a coastal battery's guns", () => {
  beforeEach(() => executeTicks(game, 60));

  test("a ship mending in a port leaves it for another when guns come to reach it", () => {
    me.buildUnit(UnitType.Port, shoreNear(885, 283), {});
    const south = me.buildUnit(UnitType.Port, shoreNear(868, 330), {});
    const w = warship(me, at(860, 290));
    executeTicks(game, 1);
    w.modifyHealth(-400);
    expect(
      sail(w, 100, () => w.warshipState().state === "docked").length,
    ).toBeLessThan(60);
    armTheCoast();
    sail(w, 400, () => w.health() >= w.maxHealth());
    expect(w.health()).toBe(w.maxHealth());
    expect(clearOfGuns(w.tile())).toBe(true);
    expect(game.euclideanDistSquared(w.tile(), south.tile())).toBeLessThan(400);
  });

  test("with no other port, it stands off to sea instead of being sunk there", () => {
    me.buildUnit(UnitType.Port, shoreNear(882, 285), {});
    const w = warship(me, at(860, 285));
    executeTicks(game, 1);
    w.modifyHealth(-500);
    sail(w, 100, () => w.warshipState().state === "docked");
    armTheCoast();
    executeTicks(game, 150);
    for (let i = 0; i < 1000; i++) {
      game.executeNextTick();
      expect(clearOfGuns(w.tile())).toBe(true);
    }
    expect(w.isActive()).toBe(true);
  });

  test("it leaves alone a merchant those guns shelter, and takes one out at sea", () => {
    armTheCoast();
    me.buildUnit(UnitType.Port, shoreNear(868, 330), {});
    const theirs = them.buildUnit(UnitType.Port, shoreNear(884, 262), {});
    const edge = 882 - COASTAL_STRIP_WIDTH;
    const w = warship(me, at(edge - 12, 270));
    const merchant = (x: number) =>
      them.buildUnit(UnitType.TradeShip, at(x, 270), {
        targetUnit: theirs,
        lastSetSafeFromPirates: 0,
      });
    // Of a country at war: only those are taken.
    me.conquer(shoreNear(868, 330));
    them.conquer(shoreNear(884, 262));
    declareWar(game, me, them);
    const sheltered = merchant(edge + 3);
    executeTicks(game, 100);
    expect(sheltered.owner()).toBe(them);
    expect(w.health()).toBe(w.maxHealth());
    const atSea = merchant(edge - 40);
    executeTicks(game, 100);
    expect(atSea.owner()).toBe(me);
  });
});

describe("submarines and planes", () => {
  test("a submarine stalks its prey round an island, never back and forth", () => {
    // Two submarines' worth of patience: Sardinia lies between them.
    const c = them.buildUnit(UnitType.AircraftCarrier, at(1000, 268), {
      patrolTile: at(1000, 268),
    });
    const s = me.buildUnit(UnitType.Submarine, at(970, 268), {
      patrolTile: at(970, 268),
    });
    s.setTargetable(false);
    game.addExecution(new SubmarineExecution(s));
    me.conquer(shoreNear(868, 330));
    them.conquer(shoreNear(884, 262));
    declareWar(game, me, them);
    const wake = sail(s, 900, () => c.health() < c.maxHealth());
    expect(c.health()).toBeLessThan(c.maxHealth());
    expect(stepsBack(wake)).toBe(0);
    expect(wake.every((t) => game.isWater(t))).toBe(true);
  });

  test("planes turn along a curve and still get where they fly to", () => {
    let flown = 0;
    for (let k = 0; k < 36; k++) {
      const flight = new Flight(500, 500, 1, 0);
      const { x, y } = { x: 500 - 60 + k * 4, y: 500 + (k % 7) * 15 - 45 };
      let ticks = 0;
      while (ticks < 200) {
        const hx = flight.hx;
        const hy = flight.hy;
        const far = Math.hypot(x - flight.x, y - flight.y);
        ticks++;
        if (flight.bankToward(x, y, 3)) break;
        // 25 degrees a tick at most while it has room.
        if (far > 20) {
          expect(hx * flight.hx + hy * flight.hy).toBeGreaterThan(0.906);
        }
      }
      expect(flight.x).toBe(x);
      expect(flight.y).toBe(y);
      // The turn costs it a few ticks, no more.
      expect(ticks).toBeLessThan(Math.hypot(x - 500, y - 500) / 3 + 16);
      flown++;
    }
    expect(flown).toBe(36);
  });

  test("a fighter that nothing brings down flies on after the flak hits it", async () => {
    game = await setup("world", { infiniteGold: true, instantBuild: true }, [
      new PlayerInfo("me", PlayerType.Human, null, "me_id"),
      new PlayerInfo("them", PlayerType.Nation, null, "them_id"),
    ]);
    me = game.player("me_id");
    them = game.player("them_id");
    game.config().setCheats({ invincible: "me", noTruce: true });
    me.conquer(shoreNear(868, 330));
    them.conquer(shoreNear(884, 262));
    const c = me.buildUnit(UnitType.AircraftCarrier, at(820, 268), {
      patrolTile: at(820, 268),
    });
    for (let i = 0; i < 6; i++) warship(them, at(845, 258 + 4 * i));
    declareWar(game, me, them);
    const wing = Array.from({ length: 4 }, () => {
      const exec = new FighterJetExecution(me, c);
      game.addExecution(exec);
      return exec;
    });
    // Time for each of them to dive on those ships many times over.
    executeTicks(game, 600);
    expect(them.units(UnitType.Warship).length).toBeLessThan(6);
    expect(me.units(UnitType.FighterJet)).toHaveLength(4);
    expect(wing.every((exec) => exec.isActive())).toBe(true);
  });

  test("of several points, a ship takes the one that turns it the least", () => {
    const here = at(720, 340);
    const ahead = at(760, 345);
    const choices = [at(690, 340), ahead, at(720, 300)];
    expect(steadiestCourse(game, here, at(710, 340), choices)).toBe(ahead);
    // Not a point too close to be a leg.
    expect(
      steadiestCourse(game, here, at(710, 340), [at(722, 340), ahead]),
    ).toBe(ahead);
  });
});
