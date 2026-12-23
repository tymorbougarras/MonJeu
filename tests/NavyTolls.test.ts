import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { CoastalBatteryExecution } from "@sovnation/engine/execution/CoastalBatteryExecution";
import { MoveWarshipExecution } from "@sovnation/engine/execution/MoveWarshipExecution";
import { TradeShipExecution } from "@sovnation/engine/execution/TradeShipExecution";
import { TransportShipExecution } from "@sovnation/engine/execution/TransportShipExecution";
import { WarshipExecution } from "@sovnation/engine/execution/WarshipExecution";
import { inTollZone, tollZones } from "@sovnation/engine/game/CoastalToll";
import { Game, Player, Unit } from "@sovnation/engine/game/Game";
import { holdCoast } from "./util/Coast";
import { setup } from "./util/Setup";

/**
 * SovNation coastal batteries: every warship on a routine course, a player's
 * included, skirts the strip under a foreign battery's guns when the detour
 * is short. Down the coast of Portugal on the test world map (see
 * CoastalToll.test.ts).
 */
let game: Game;
let owner: Player;
let ai: Player;
let human: Player;

function inZone(tile: TileRef): boolean {
  return tollZones(game).some((z) => inTollZone(z, game.x(tile), game.y(tile)));
}

/** Tiles a warship crosses on patrol from (878, 225) to (879, 296). */
function patrolCourse(p: Player): TileRef[] {
  const start = game.ref(878, 225);
  const goal = game.ref(879, 296);
  const ship = p.buildUnit(UnitType.Warship, start, { patrolTile: start });
  game.addExecution(new WarshipExecution(ship));
  game.executeNextTick();
  ship.setTargetTile(goal);
  const course: TileRef[] = [ship.tile()];
  for (let i = 0; i < 200 && game.manhattanDist(ship.tile(), goal) > 1; i++) {
    ship.setTargetTile(goal);
    game.executeNextTick();
    course.push(ship.tile());
  }
  expect(game.manhattanDist(ship.tile(), goal)).toBeLessThanOrEqual(1);
  ship.delete(false);
  return course;
}

describe("warships and coastal tolls", () => {
  beforeEach(async () => {
    game = await setup("world", { instantBuild: true }, [
      new PlayerInfo("owner", PlayerType.Human, null, "owner_id"),
      new PlayerInfo("human", PlayerType.Human, null, "human_id"),
    ]);
    game.addPlayer(new PlayerInfo("ai", PlayerType.Nation, null, "ai_id"));
    owner = game.player("owner_id");
    human = game.player("human_id");
    ai = game.player("ai_id");
    const tile = game.ref(882, 270);
    holdCoast(game, owner, tile);
    owner.buildUnit(UnitType.CoastalBattery, tile, {});
    game.executeNextTick();
  });

  test("its owner's warship sails close along that coast", () => {
    expect(patrolCourse(owner).some(inZone)).toBe(true);
  });

  test("an AI's warship on patrol keeps off it", () => {
    expect(patrolCourse(ai).some(inZone)).toBe(false);
  });

  test("and so does a player's", () => {
    expect(patrolCourse(human).some(inZone)).toBe(false);
  });

  /** Where `unit` sails until it is gone. */
  function track(unit: Unit, ticks = 400): TileRef[] {
    const course: TileRef[] = [];
    for (let i = 0; i < ticks && unit.isActive(); i++) {
      course.push(unit.tile());
      game.executeNextTick();
    }
    return course;
  }

  /** The westernmost shore at that height. */
  function shoreAt(y: number): TileRef {
    let x = 850;
    while (!game.isLand(game.ref(x, y))) x++;
    return game.ref(x, y);
  }

  // Shores that no gun defends, one on each side of that coast.
  const NORTH = 226;
  const SOUTH = 330;

  test.each(["human", "ai"])("a troop boat of the %s keeps off it", (who) => {
    const p = who === "human" ? human : ai;
    const [north, south] = [shoreAt(NORTH), shoreAt(SOUTH)];
    expect(inZone(north) || inZone(south)).toBe(false);
    p.conquer(north);
    p.addTroops(50_000);
    game.addExecution(new TransportShipExecution(p, south, 5_000));
    game.executeNextTick();
    const [boat] = p.units(UnitType.TransportShip);
    const crossing = track(boat);
    expect(game.owner(south)).toBe(p);
    expect(crossing.length).toBeGreaterThan(80);
    expect(crossing.some(inZone)).toBe(false);
  });

  test.each(["human", "ai"])("a merchant of the %s keeps off it", (who) => {
    const [p, buyer] = who === "human" ? [human, ai] : [ai, human];
    const [north, south] = [shoreAt(NORTH), shoreAt(SOUTH)];
    p.conquer(north);
    buyer.conquer(south);
    const from = p.buildUnit(UnitType.Port, north, {});
    const to = buyer.buildUnit(UnitType.Port, south, {});
    game.addExecution(new TradeShipExecution(p, from, to));
    game.executeNextTick();
    game.executeNextTick();
    const [merchant] = p.units(UnitType.TradeShip);
    const gold = p.gold();
    const voyage = track(merchant);
    expect(p.gold()).toBeGreaterThan(gold);
    expect(voyage.length).toBeGreaterThan(80);
    expect(voyage.some(inZone)).toBe(false);
  });

  test("a chase goes straight, guns or no guns", () => {
    for (let i = 0; i < 60; i++) game.executeNextTick();
    // The prey is on the other side of the strip, up the same coast.
    const start = game.ref(879, 240);
    const hunter = human.buildUnit(UnitType.Warship, start, {
      patrolTile: start,
    });
    game.addExecution(new WarshipExecution(hunter));
    human.buildUnit(UnitType.Port, shoreAt(226), {});
    const port = ai.buildUnit(UnitType.Port, shoreAt(330), {});
    const prey = ai.buildUnit(UnitType.TradeShip, game.ref(879, 280), {
      targetUnit: port,
      lastSetSafeFromPirates: -10_000,
    });
    // It lies under no gun of its hunter's enemies: those are of a third side.
    human.createAllianceRequest(owner)?.accept();
    human.conquer(shoreAt(226));
    ai.conquer(shoreAt(330));
    game.wars().hostile(human, ai, game.ticks());
    const course: TileRef[] = [];
    for (let i = 0; i < 100 && prey.owner() !== human; i++) {
      game.executeNextTick();
      course.push(hunter.tile());
    }
    expect(prey.owner()).toBe(human);
    expect(course.some(inZone)).toBe(true);
  });

  test.each([
    ["sent through", true],
    ["on the wrong side of its station", false],
  ])(
    "a strait lined with guns costs a warship dear, but lets it through: %s",
    (_, sent) => {
      // Gibraltar, a battery on each shore.
      for (const [x, y] of [
        [901, 290],
        [903, 293],
      ]) {
        const gun = game.ref(x, y);
        expect(game.isLand(gun)).toBe(true);
        holdCoast(game, owner, gun);
        const battery = owner.buildUnit(UnitType.CoastalBattery, gun, {});
        game.addExecution(new CoastalBatteryExecution(battery));
      }
      const start = game.ref(860, 291);
      const goal = game.ref(940, 289);
      const ship = human.buildUnit(UnitType.Warship, start, {
        patrolTile: sent ? start : goal,
      });
      game.addExecution(new WarshipExecution(ship));
      game.executeNextTick();
      game.executeNextTick();
      if (sent) {
        game.addExecution(new MoveWarshipExecution(human, [ship.id()], goal));
      } else {
        ship.setTargetTile(undefined);
      }
      for (
        let i = 0;
        i < 300 && game.manhattanDist(ship.tile(), goal) > 12;
        i++
      ) {
        game.executeNextTick();
      }
      expect(game.manhattanDist(ship.tile(), goal)).toBeLessThanOrEqual(12);
      expect(ship.health()).toBeLessThan(ship.maxHealth());
      expect(ship.health()).toBeGreaterThan(0);
    },
  );
});
