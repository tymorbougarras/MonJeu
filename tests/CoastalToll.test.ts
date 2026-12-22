import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { COASTAL_TOLL_GOLD } from "@sovnation/engine-lib/game/Balance";
import { coastalBatteryRange } from "@sovnation/engine-lib/game/CoastalBattery";
import {
  inTollZone,
  mayBeTolled,
  tollWaters,
  tollZones,
} from "@sovnation/engine/game/CoastalToll";
import { Game, Player, Unit } from "@sovnation/engine/game/Game";
import { WaterPathFinder } from "@sovnation/engine/pathfinding/PathFinder";
import { TOLL_DETOUR_MAX_EXTRA } from "@sovnation/engine/pathfinding/TollDetour";
import { setup } from "./util/Setup";

/**
 * SovNation coastal toll on the test world map (2000×1000). The Strait of
 * Gibraltar is two tiles wide there, at y 291–292 between x 899 and 906;
 * the Atlantic west of x 880 is open sea.
 */
let game: Game;
let me: Player;
let them: Player;

const TOLL = BigInt(COASTAL_TOLL_GOLD);

function batteryAt(owner: Player, x: number, y: number): Unit {
  const tile = game.ref(x, y);
  expect(game.isLand(tile)).toBe(true);
  owner.conquer(tile);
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
  const r = coastalBatteryRange(battery.level());
  return game.euclideanDistSquared(battery.tile(), tile) <= r * r;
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

  test("the map of squares knows every zone, and its changes", () => {
    expect(tollWaters(game).zones).toHaveLength(0);
    batteryAt(me, 903, 290);
    // Somewhere else on land.
    let x = 1200;
    while (!game.isLand(game.ref(x, 290))) x++;
    const battery = batteryAt(them, x, 290);
    game.executeNextTick();
    const everyZoneIsMarked = () => {
      const waters = tollWaters(game);
      let far = 0;
      for (let y = 0; y < game.height(); y += 3) {
        for (let x = 0; x < game.width(); x += 3) {
          const near = mayBeTolled(waters, x, y);
          if (!near) far++;
          if (waters.zones.some((z) => inTollZone(z, x, y))) {
            expect(near).toBe(true);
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
    game.executeNextTick();
    const wider = everyZoneIsMarked();
    expect(wider).not.toBe(zones);
    expect(wider[1].r).toBeGreaterThan(zones[1].r);
    battery.delete();
    game.executeNextTick();
    expect(everyZoneIsMarked()).toHaveLength(1);
  });

  test("a foreign ship entering the zone pays its owner once, and loses nothing", () => {
    const battery = batteryAt(me, 903, 290);
    const ship = warshipAt(them, 845, 291);
    game.executeNextTick();
    expect(tollZones(game)).toHaveLength(1);

    const mine = me.gold();
    const theirs = them.gold();
    sail(ship, 860, 291); // still outside (43 tiles off)
    expect(me.gold()).toBe(mine);
    sail(ship, 866, 291); // inside: the toll
    expect(inZone(battery, ship.tile())).toBe(true);
    expect(me.gold()).toBe(mine + TOLL);
    sail(ship, 870, 291); // lingering pays nothing more
    sail(ship, 880, 291);
    expect(me.gold()).toBe(mine + TOLL);
    expect(them.gold()).toBe(theirs);

    // Out and back in: a new passage.
    sail(ship, 850, 291);
    sail(ship, 866, 291);
    expect(me.gold()).toBe(mine + 2n * TOLL);
  });

  test("own ships pay nothing", () => {
    batteryAt(me, 903, 290);
    const ship = warshipAt(me, 845, 291);
    game.executeNextTick();
    const mine = me.gold();
    sail(ship, 866, 291);
    expect(me.gold()).toBe(mine);
  });

  test("overlapping batteries of one owner charge one toll", () => {
    batteryAt(me, 903, 290);
    batteryAt(me, 900, 289);
    const ship = warshipAt(them, 845, 291);
    game.executeNextTick();
    expect(tollZones(game)).toHaveLength(2);
    const mine = me.gold();
    sail(ship, 866, 291);
    sail(ship, 890, 291);
    expect(me.gold()).toBe(mine + TOLL);
  });

  test("a battery under construction or a submerged submarine charges nothing", () => {
    const battery = batteryAt(me, 903, 290);
    battery.setUnderConstruction(true);
    const ship = warshipAt(them, 845, 291);
    game.executeNextTick();
    let mine = me.gold();
    sail(ship, 866, 291);
    expect(me.gold()).toBe(mine);

    battery.setUnderConstruction(false);
    const sub = them.buildUnit(UnitType.Submarine, game.ref(845, 292), {
      patrolTile: game.ref(845, 292),
    });
    sub.setTargetable(false);
    game.executeNextTick();
    mine = me.gold();
    sail(sub, 866, 292);
    expect(me.gold()).toBe(mine);
  });

  describe("automated ships", () => {
    function route(owner: Player | null, from: TileRef, to: TileRef) {
      const pf = new WaterPathFinder(game);
      const path = pf.findPath(from, to, owner);
      expect(path).not.toBeNull();
      return path!;
    }

    test("skirt a zone on the open sea when the detour is short", () => {
      // Off Portugal: a route down the coast, a battery on the coast.
      const from = game.ref(850, 240);
      const to = game.ref(850, 300);
      const straight = route(null, from, to);
      const battery = batteryAt(me, 884, 270);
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

    test("don't skirt a zone they sail to", () => {
      const battery = batteryAt(me, 884, 270);
      game.executeNextTick();
      const from = game.ref(850, 240);
      // A destination inside the zone.
      const to = game.ref(860, 270);
      expect(inZone(battery, to)).toBe(true);
      expect(route(them, from, to)).toEqual(route(null, from, to));
    });
  });
});
