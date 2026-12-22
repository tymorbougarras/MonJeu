import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { COASTAL_TOLL_GOLD } from "@sovnation/engine-lib/game/Balance";
import {
  COASTAL_STRIP_WIDTH,
  CoastalStrip,
  coastalBatteryRange,
} from "@sovnation/engine-lib/game/CoastalBattery";
import { unpackMotionPlans } from "@sovnation/engine-lib/game/MotionPlans";
import { TransportShipExecution } from "@sovnation/engine/execution/TransportShipExecution";
import {
  gunOn,
  inTollZone,
  tollWaters,
  tollZones,
  underCoastalGuns,
  zonesNear,
} from "@sovnation/engine/game/CoastalToll";
import { Game, Player, Unit } from "@sovnation/engine/game/Game";
import { WaterPathFinder } from "@sovnation/engine/pathfinding/PathFinder";
import { TOLL_DETOUR_MAX_EXTRA } from "@sovnation/engine/pathfinding/TollDetour";
import { holdCoast } from "./util/Coast";
import { setup } from "./util/Setup";
import { roundTrip } from "./util/Snapshot";

/**
 * SovNation coastal toll on the test world map (2000×1000). The Strait of
 * Gibraltar is two tiles wide there, at y 291–292 between x 899 and 906;
 * the Atlantic west of x 880 is open sea, and the coast of Portugal runs down
 * x 882–886 between y 246 and 284.
 */
let game: Game;
let me: Player;
let them: Player;

const TOLL = BigInt(COASTAL_TOLL_GOLD);

function batteryAt(owner: Player, x: number, y: number): Unit {
  const tile = game.ref(x, y);
  expect(game.isLand(tile)).toBe(true);
  if (!game.hasOwner(tile)) owner.conquer(tile);
  holdCoast(game, owner, tile);
  return owner.buildUnit(UnitType.CoastalBattery, tile, {});
}

function warshipAt(owner: Player, x: number, y: number): Unit {
  const tile = game.ref(x, y);
  return owner.buildUnit(UnitType.Warship, tile, { patrolTile: tile });
}

function sail(ship: Unit, x: number, y: number) {
  const tile = game.ref(x, y);
  expect(game.isWater(tile)).toBe(true);
  ship.move(tile);
}

function inZone(battery: Unit, tile: TileRef): boolean {
  return tollZones(game).some(
    (z) => z.battery === battery && inTollZone(z, game.x(tile), game.y(tile)),
  );
}

/** The first tile of `battery`'s zone, sailing east along y from x 845. */
function edgeOf(battery: Unit, y: number): number {
  for (let x = 845; x < 930; x++) if (inZone(battery, game.ref(x, y))) return x;
  throw new Error("no zone on that course");
}

describe("coastal toll", () => {
  beforeEach(async () => {
    game = await setup("world", { instantBuild: true }, [
      new PlayerInfo("me", PlayerType.Human, null, "me_id"),
      new PlayerInfo("them", PlayerType.Human, null, "them_id"),
    ]);
    me = game.player("me_id");
    them = game.player("them_id");
  });

  test("the zone is a thin strip along the shore its owner holds", () => {
    const battery = batteryAt(me, 882, 270);
    const range = coastalBatteryRange(battery.level());
    game.executeNextTick();
    const [zone] = tollZones(game);
    const shore: [number, number][] = [];
    zone.strip.forEachShore((x, y) => shore.push([x, y]));
    expect(shore.length).toBeGreaterThan(40);
    for (const [x, y] of shore) {
      expect(game.owner(game.ref(x, y))).toBe(me);
      expect((x - 882) ** 2 + (y - 270) ** 2).toBeLessThanOrEqual(range ** 2);
    }
    let water = 0;
    for (let y = 270 - range - 8; y <= 270 + range + 8; y++) {
      for (let x = 882 - range - 8; x <= 882 + range + 8; x++) {
        const off = Math.min(
          ...shore.map(([sx, sy]) => (sx - x) ** 2 + (sy - y) ** 2),
        );
        const inside =
          game.isWater(game.ref(x, y)) && off <= COASTAL_STRIP_WIDTH ** 2;
        expect(inTollZone(zone, x, y)).toBe(inside);
        if (!inside) continue;
        water++;
        expect(zone.strip.ringAt(x, y)).toBe(Math.ceil(Math.sqrt(off)));
      }
    }
    // A sliver of the disc it used to be.
    expect(water).toBeLessThan((Math.PI * range ** 2) / 6);
  });

  test("it follows the shore as it changes hands", () => {
    const battery = batteryAt(me, 882, 270);
    game.executeNextTick();
    const [zone] = tollZones(game);
    const off = game.ref(880, 255);
    expect(inZone(battery, off)).toBe(true);
    expect(underCoastalGuns(game, them, off)).toBe(true);
    expect(underCoastalGuns(game, me, off)).toBe(false);
    // Land changes behind the coast: the very same zone.
    them.conquer(game.ref(895, 270));
    game.executeNextTick();
    expect(tollZones(game)[0]).toBe(zone);
    // The north of that coast falls: no gun fires for it any more.
    for (let y = 243; y < 264; y++) {
      for (let x = 880; x < 896; x++) {
        const tile = game.ref(x, y);
        if (game.isLand(tile)) them.conquer(tile);
      }
    }
    game.executeNextTick();
    expect(tollZones(game)[0]).not.toBe(zone);
    expect(inZone(battery, off)).toBe(false);
    expect(inZone(battery, game.ref(880, 270))).toBe(true);
  });

  test("the margin is counted from the strip", () => {
    batteryAt(me, 882, 270);
    game.executeNextTick();
    // The shore is at x 882 there, the cape at (881, 273).
    const edge = 882 - COASTAL_STRIP_WIDTH;
    expect(underCoastalGuns(game, them, game.ref(edge, 270))).toBe(true);
    const out = game.ref(edge - 4, 270);
    expect(underCoastalGuns(game, them, out)).toBe(false);
    expect(underCoastalGuns(game, them, out, 2)).toBe(false);
    expect(underCoastalGuns(game, them, out, 4)).toBe(true);
  });

  test("the map of squares knows every zone, and its changes", () => {
    expect(tollWaters(game).zones).toHaveLength(0);
    batteryAt(me, 903, 290);
    // Somewhere else on the coast.
    let x = 1200;
    while (!game.isShore(game.ref(x, 290)) || !game.isLand(game.ref(x, 290))) {
      x++;
    }
    const battery = batteryAt(them, x, 290);
    game.executeNextTick();
    const everyZoneIsMarked = () => {
      const waters = tollWaters(game);
      let far = 0;
      for (let y = 0; y < game.height(); y += 3) {
        for (let x = 0; x < game.width(); x += 3) {
          const near = zonesNear(waters, x, y);
          if (near.length === 0) far++;
          for (const zone of waters.zones) {
            if (inTollZone(zone, x, y)) expect(near).toContain(zone);
          }
        }
      }
      // Most of the map is far from any zone, or it would be no help.
      expect(far).toBeGreaterThan(200_000);
      return waters.zones;
    };
    const zones = everyZoneIsMarked();
    expect(zones).toHaveLength(2);
    // The same list for as long as nothing changes, another one after.
    game.executeNextTick();
    expect(tollZones(game)).toBe(zones);
    battery.increaseLevel();
    holdCoast(game, them, battery.tile(), coastalBatteryRange(2));
    game.executeNextTick();
    const wider = everyZoneIsMarked();
    expect(wider).not.toBe(zones);
    expect(wider[0]).toBe(zones[0]);
    expect(wider[1].strip.survey.tiles.length).toBeGreaterThan(
      zones[1].strip.survey.tiles.length,
    );
    battery.delete();
    game.executeNextTick();
    expect(everyZoneIsMarked()).toHaveLength(1);
  });

  test("on a front that moves back and forth, the strips are the shore's of the day", () => {
    batteryAt(me, 882, 270);
    batteryAt(me, 885, 262);
    batteryAt(them, 903, 290);
    game.executeNextTick();
    const coast = tollZones(game).flatMap((z) => [...z.strip.survey.tiles]);
    // Always the same draw.
    let seed = 7;
    const draw = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    let redrawn = 0;
    for (let tick = 0; tick < 40; tick++) {
      const before = tollZones(game);
      for (let i = 0; i < draw(4); i++) {
        const tile = coast[draw(coast.length)];
        const taker = [me, them][draw(2)];
        const holder = game.owner(tile);
        if (holder.isPlayer() && draw(3) === 0) holder.relinquish(tile);
        else if (holder !== taker) taker.conquer(tile);
      }
      game.executeNextTick();
      const waters = tollWaters(game);
      waters.zones.forEach((zone, i) => {
        const { survey, owner } = zone.strip;
        const afresh = new CoastalStrip(game.map(), survey, owner);
        expect(zone.strip.isUpToDate(game.map())).toBe(true);
        expect(zone.strip.rings).toEqual(afresh.rings);
        if (zone !== before[i]) redrawn++;
        for (const tile of survey.tiles) {
          const near = zonesNear(waters, game.x(tile), game.y(tile));
          expect(near).toContain(zone);
          expect(near.every((z) => waters.zones.includes(z))).toBe(true);
        }
      });
    }
    // Some of them each time, not all of them.
    expect(redrawn).toBeGreaterThan(20);
    expect(redrawn).toBeLessThan(100);
  });

  test("a saved game finds the same zones again", async () => {
    batteryAt(me, 882, 270);
    batteryAt(them, 903, 290);
    game.executeNextTick();
    const { restored } = await roundTrip(game, "world");
    const before = tollZones(game);
    const after = tollZones(restored);
    expect(after).toHaveLength(2);
    after.forEach((zone, i) => {
      expect(zone.owner.id()).toBe(before[i].owner.id());
      expect(zone.strip.rings).toEqual(before[i].strip.rings);
    });
  });

  test("one gun at a time, however many batteries watch those waters", () => {
    const north = batteryAt(me, 885, 262);
    const south = batteryAt(me, 882, 272);
    const ship = warshipAt(them, 880, 264);
    game.executeNextTick();
    expect(inZone(north, ship.tile())).toBe(true);
    expect(inZone(south, ship.tile())).toBe(true);
    expect(gunOn(game, ship)).toBe(north);
    sail(ship, 880, 269);
    expect(gunOn(game, ship)).toBe(south);
    // Out of the strip, no gun at all; nor on a ship of its own side.
    sail(ship, 870, 269);
    expect(gunOn(game, ship)).toBeNull();
    expect(gunOn(game, warshipAt(me, 880, 264))).toBeNull();
  });

  test("a foreign ship entering the zone pays its owner once, and loses nothing", () => {
    const battery = batteryAt(me, 903, 290);
    const ship = warshipAt(them, 845, 291);
    game.executeNextTick();
    expect(tollZones(game)).toHaveLength(1);
    const edge = edgeOf(battery, 291);

    const mine = me.gold();
    const theirs = them.gold();
    sail(ship, edge - 1, 291); // still outside
    expect(me.gold()).toBe(mine);
    sail(ship, edge, 291); // inside: the toll
    expect(me.gold()).toBe(mine + TOLL);
    sail(ship, edge + 1, 291); // lingering pays nothing more
    sail(ship, edge + 2, 291);
    expect(me.gold()).toBe(mine + TOLL);
    expect(them.gold()).toBe(theirs);

    // Out and back in: a new passage.
    sail(ship, edge - 10, 291);
    sail(ship, edge, 291);
    expect(me.gold()).toBe(mine + 2n * TOLL);
  });

  test("own ships pay nothing", () => {
    const battery = batteryAt(me, 903, 290);
    const ship = warshipAt(me, 845, 291);
    game.executeNextTick();
    const mine = me.gold();
    sail(ship, edgeOf(battery, 291), 291);
    expect(me.gold()).toBe(mine);
  });

  test("overlapping batteries of one owner charge one toll", () => {
    const first = batteryAt(me, 903, 290);
    const second = batteryAt(me, 900, 289);
    const ship = warshipAt(them, 845, 291);
    game.executeNextTick();
    expect(tollZones(game)).toHaveLength(2);
    const mine = me.gold();
    const edge = Math.max(edgeOf(first, 291), edgeOf(second, 291));
    for (let x = 846; x <= edge + 2; x++) sail(ship, x, 291);
    expect(inZone(first, ship.tile())).toBe(true);
    expect(inZone(second, ship.tile())).toBe(true);
    expect(me.gold()).toBe(mine + TOLL);
  });

  test("a battery under construction or a submerged submarine charges nothing", () => {
    const battery = batteryAt(me, 903, 290);
    game.executeNextTick();
    const edge = edgeOf(battery, 291);
    battery.setUnderConstruction(true);
    const ship = warshipAt(them, 845, 291);
    game.executeNextTick();
    let mine = me.gold();
    sail(ship, edge, 291);
    expect(me.gold()).toBe(mine);

    battery.setUnderConstruction(false);
    const sub = them.buildUnit(UnitType.Submarine, game.ref(845, 291), {
      patrolTile: game.ref(845, 291),
    });
    sub.setTargetable(false);
    game.executeNextTick();
    mine = me.gold();
    sail(sub, edge, 291);
    expect(inZone(battery, sub.tile())).toBe(true);
    expect(me.gold()).toBe(mine);
  });

  describe("ships on their way", () => {
    function route(owner: Player | null, from: TileRef, to: TileRef) {
      const pf = new WaterPathFinder(game);
      const path = pf.findPath(from, to, owner);
      expect(path).not.toBeNull();
      return path!;
    }

    test("skirt a zone on the open sea when the detour is short", () => {
      // Off Portugal: a route close along the coast, a battery on it.
      const from = game.ref(878, 225);
      const to = game.ref(879, 296);
      const straight = route(null, from, to);
      const battery = batteryAt(me, 882, 270);
      game.executeNextTick();
      expect(straight.some((t) => inZone(battery, t))).toBe(true);

      const skirted = route(them, from, to);
      expect(skirted[0]).toBe(straight[0]);
      expect(skirted[skirted.length - 1]).toBe(to);
      expect(skirted.some((t) => inZone(battery, t))).toBe(false);
      expect(skirted.length - straight.length).toBeLessThanOrEqual(
        TOLL_DETOUR_MAX_EXTRA,
      );
      // Every step is to a neighbouring water tile.
      for (let i = 1; i < skirted.length; i++) {
        const a = skirted[i - 1];
        const b = skirted[i];
        expect(
          Math.max(
            Math.abs(game.x(a) - game.x(b)),
            Math.abs(game.y(a) - game.y(b)),
          ),
        ).toBeLessThanOrEqual(1);
        if (i < skirted.length - 1) expect(game.isWater(b)).toBe(true);
      }

      // The battery's owner sails straight through its own waters.
      expect(route(me, from, to)).toEqual(straight);
    });

    test("go through a strait they can't avoid, and pay", () => {
      const from = game.ref(850, 291);
      const to = game.ref(940, 289);
      const battery = batteryAt(me, 903, 290);
      game.executeNextTick();
      const straight = route(null, from, to);
      const through = route(them, from, to);
      expect(through).toEqual(straight);
      expect(through.some((t) => inZone(battery, t))).toBe(true);

      // Sailing it charges the toll once.
      const ship = warshipAt(them, game.x(from), game.y(from));
      const mine = me.gold();
      for (const t of through.slice(1)) ship.move(t);
      expect(me.gold()).toBe(mine + TOLL);
    });

    test("a boat keeps the route it told, though a battery falls as it leaves", () => {
      const shoreNear = (x: number, y: number) => {
        let best = -1;
        let nearest = Infinity;
        for (let dy = -12; dy <= 12; dy++) {
          for (let dx = -12; dx <= 12; dx++) {
            const tile = game.ref(x + dx, y + dy);
            const off = dx * dx + dy * dy;
            if (!game.isShore(tile) || off >= nearest) continue;
            best = tile;
            nearest = off;
          }
        }
        return best;
      };
      const battery = batteryAt(me, 882, 270);
      const home = shoreNear(908, 217);
      const beach = shoreNear(882, 330);
      them.conquer(home);
      if (!game.hasOwner(beach)) me.conquer(beach);
      them.addTroops(10_000);
      game.executeNextTick();
      game.addExecution(new TransportShipExecution(them, beach, 1000, true));
      const told = () =>
        unpackMotionPlans(game.drainPackedMotionPlans() ?? new Uint32Array())
          .filter((plan) => plan.kind === "grid")
          .pop();
      let plan: ReturnType<typeof told>;
      while (them.units(UnitType.TransportShip).length === 0) {
        game.executeNextTick();
        plan = told();
      }
      const [boat] = them.units(UnitType.TransportShip);
      const route = [...plan!.path];
      expect(route.some((t) => inZone(battery, t))).toBe(false);
      battery.delete();
      const sailed = [boat.tile()];
      while (boat.isActive() && sailed.length < 500) {
        game.executeNextTick();
        plan = told() ?? plan;
        if (boat.tile() !== sailed[sailed.length - 1]) sailed.push(boat.tile());
      }
      expect([...plan!.path]).toEqual(route);
      expect(sailed.length).toBeGreaterThan(50);
      expect(route.slice(0, sailed.length)).toEqual(sailed);
    });

    test("don't skirt a zone they sail to", () => {
      const battery = batteryAt(me, 882, 270);
      game.executeNextTick();
      const from = game.ref(850, 270);
      // A destination inside the zone.
      const to = game.ref(880, 270);
      expect(inZone(battery, to)).toBe(true);
      expect(route(them, from, to)).toEqual(route(null, from, to));
    });
  });
});
