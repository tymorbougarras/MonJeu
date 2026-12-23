import {
  Difficulty,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { CoastalBatteryExecution } from "@sovnation/engine/execution/CoastalBatteryExecution";
import { MoveWarshipExecution } from "@sovnation/engine/execution/MoveWarshipExecution";
import { NationEmojiBehavior } from "@sovnation/engine/execution/nation/NationEmojiBehavior";
import { NationWarshipBehavior } from "@sovnation/engine/execution/nation/NationWarshipBehavior";
import { firstWaterClearOf } from "@sovnation/engine/execution/utils/Seamanship";
import { WarshipExecution } from "@sovnation/engine/execution/WarshipExecution";
import { underCoastalGuns } from "@sovnation/engine/game/CoastalToll";
import { Game, Player, Unit } from "@sovnation/engine/game/Game";
import { drawnGame } from "./util/RiverMap";
import { TestConfig } from "./util/TestConfig";
import {
  DEEP_WINTER,
  SUMMER,
  setupSeasons,
  tileNear,
  turnTo,
} from "./util/Winter";

/**
 * SovNation coastal batteries: seas joined by a channel four tiles wide, its
 * south bank held by an enemy with batteries. Sailing it costs a warship more
 * shells than it can take, or not, as it is long.
 */
const NORTH = 48;
const SOUTH = 51;
const MIDDLE = 50;

const info = (name: string, type: PlayerType) =>
  new PlayerInfo(name, type, null, `${name}_id`);

/** Two seas `width` tiles apart from side to side, between them a channel. */
function channelGame(
  width: number,
  from: number,
  to: number,
  me = PlayerType.Nation,
  difficulty = Difficulty.Medium,
): Promise<Game> {
  return drawnGame(
    width,
    100,
    (x, y) => {
      if (x < 4 || x >= width - 4) return false;
      if (x < from || x > to) return y >= 4 && y < 96;
      return y >= NORTH && y <= SOUTH;
    },
    [info("me", me), info("foe", PlayerType.Human)],
    { config: { instantBuild: true, difficulty }, ConfigClass: TestConfig },
  );
}

function own(
  game: Game,
  player: Player,
  [x0, x1]: number[],
  [y0, y1]: number[],
) {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const tile = game.ref(x, y);
      if (game.isLand(tile) && !game.hasOwner(tile)) player.conquer(tile);
    }
  }
}

/** The south bank from `x0` to `x1`, a battery every 60 tiles. */
function guard(game: Game, x0: number, x1: number): void {
  const foe = game.player("foe_id");
  own(game, foe, [x0, x1], [SOUTH + 1, SOUTH + 3]);
  for (let x = Math.min(x0 + 40, x1); x <= x1; x += 60) {
    const tile = game.ref(x, SOUTH + 1);
    const battery = foe.buildUnit(UnitType.CoastalBattery, tile, {});
    game.addExecution(new CoastalBatteryExecution(battery));
  }
  run(game, 2);
}

function warship(game: Game, x: number, y = MIDDLE, hull = 1000): Unit {
  const at = game.ref(x, y);
  const me = game.player("me_id");
  const ship = me.buildUnit(UnitType.Warship, at, { patrolTile: at });
  game.addExecution(new WarshipExecution(ship));
  run(game, 2);
  ship.modifyHealth(hull - ship.health());
  return ship;
}

function send(game: Game, ship: Unit, x: number): void {
  const to = game.ref(x, MIDDLE);
  game.addExecution(new MoveWarshipExecution(ship.owner(), [ship.id()], to));
}

/** What its owner is told meanwhile. */
function run(game: Game, ticks: number): string[] {
  const told: string[] = [];
  for (let i = 0; i < ticks; i++) {
    const updates = game.executeNextTick();
    for (const event of updates[GameUpdateType.DisplayEvent] ?? []) {
      told.push(event.message);
    }
  }
  return told;
}

const KEPT_BACK = "events_display.warship_kept_back";

describe("a channel guarded from end to end", () => {
  test.each([60, 76, 85])(
    "a ship sent through from x = %i turns back, in its first tiles too",
    async (x) => {
      const game = await channelGame(400, 5, 299);
      guard(game, 80, 280);
      const ship = warship(game, x);
      send(game, ship, 350);
      run(game, 400);
      expect(ship.isActive()).toBe(true);
      expect(game.x(ship.tile())).toBeLessThan(80);
      expect(ship.health()).toBeGreaterThanOrEqual(700);
    },
  );

  test("between two of them, a ship kept back stays where no gun reaches", async () => {
    const game = await channelGame(500, 81, 359, PlayerType.Human);
    guard(game, 130, 213);
    guard(game, 227, 310);
    const me = game.player("me_id");
    const ship = me.buildUnit(UnitType.Warship, game.ref(220, MIDDLE), {
      patrolTile: game.ref(430, MIDDLE),
    });
    ship.modifyHealth(-300);
    game.addExecution(new WarshipExecution(ship));
    expect(run(game, 600).filter((news) => news === KEPT_BACK)).toHaveLength(1);
    expect(ship.health()).toBeGreaterThanOrEqual(700);
    expect(underCoastalGuns(game, me, ship.tile())).toBe(false);
    const station = ship.warshipState().patrolTile!;
    expect(Math.abs(game.x(station) - 220)).toBeLessThan(5);
  });

  test("the water a ship makes for is on its side, clear of the guns if it can", async () => {
    const game = await channelGame(500, 81, 359);
    guard(game, 130, 213);
    guard(game, 227, 310);
    const me = game.player("me_id");
    const from = (x: number) => {
      const found = firstWaterClearOf(
        game,
        game.ref(x, MIDDLE),
        (tile) => underCoastalGuns(game, me, tile, 4),
        (tile) => underCoastalGuns(game, me, tile),
      );
      return found === null ? null : game.x(found);
    };
    expect(from(100)).toBe(100);
    // Under the guns, out by the closest end: into the sea, or between them.
    expect(from(140)).toBeLessThan(125);
    expect(from(210)).toBeGreaterThan(213);
    expect(from(210)).toBeLessThan(227);
    expect(from(220)).toBe(220);
  });

  test("asked again and again to go through, it still goes and mends", async () => {
    const game = await channelGame(
      600,
      151,
      329,
      PlayerType.Nation,
      Difficulty.Impossible,
    );
    const me = game.player("me_id");
    const foe = game.player("foe_id");
    own(game, me, [0, 3], [0, 99]);
    guard(game, 152, 320);
    me.buildUnit(UnitType.Port, game.ref(3, 50), {});
    const far = game.ref(560, MIDDLE);
    const raider = foe.buildUnit(UnitType.Warship, far, { patrolTile: far });
    const ships = [warship(game, 100, 30, 400), warship(game, 100, 70, 400)];
    const homes = ships.map((s) => s.warshipState().patrolTile);
    const random = new PseudoRandom(42);
    const emojis = new NationEmojiBehavior(random, game, me);
    const ai = new NationWarshipBehavior(random, game, me, emojis, null);
    let asked = 0;
    const mended = new Set<Unit>();
    for (let i = 0; i < 600 && mended.size < 2; i++) {
      if (i % 40 === 0) {
        ai.clearSeaLane(raider);
        for (const s of ships) {
          if (s.warshipState().patrolTile === raider.tile()) asked++;
        }
      }
      run(game, 1);
      for (const s of ships) {
        if (s.warshipState().state === "docked") mended.add(s);
      }
      expect(ships.map((s) => s.warshipState().patrolTile)).toEqual(homes);
    }
    expect(asked).toBeGreaterThan(0);
    expect(mended.size).toBe(2);
  });
});

describe("a person's ship", () => {
  async function world() {
    const game = await channelGame(600, 151, 359, PlayerType.Human);
    own(game, game.player("me_id"), [0, 3], [0, 99]);
    guard(game, 152, 350);
    game.player("me_id").buildUnit(UnitType.Port, game.ref(3, 50), {});
    return game;
  }

  function embargo(game: Game, ticks: number): void {
    game.influences().add({
      kind: "embargo",
      id: game.influences().newID(),
      author: game.player("foe_id").smallID(),
      target: game.player("me_id").smallID(),
      since: game.ticks(),
      until: game.ticks() + ticks,
      paid: 0,
      grounded: true,
    });
  }

  test("an order given under an embargo is carried out once it is over", async () => {
    const game = await world();
    const ship = warship(game, 60);
    embargo(game, 200);
    run(game, 60);
    send(game, ship, 450);
    const told = run(game, 20);
    expect(ship.warshipState().state).not.toBe("patrolling");
    told.push(...run(game, 700));
    expect(told).not.toContain(KEPT_BACK);
    // Obeyed: it went into the guns, whatever that costs it.
    expect(!ship.isActive() || game.x(ship.tile()) > 200).toBe(true);
  });

  test("and, hurt on its way there, it presses on", async () => {
    const game = await world();
    const ship = warship(game, 60);
    embargo(game, 20);
    run(game, 5);
    send(game, ship, 450);
    for (let i = 0; i < 400 && game.x(ship.tile()) > 5; i++) run(game, 1);
    for (let i = 0; i < 400 && game.x(ship.tile()) < 100; i++) run(game, 1);
    ship.modifyHealth(500 - ship.health());
    run(game, 30);
    expect(ship.warshipState().state).toBe("patrolling");
    expect(game.x(ship.tile())).toBeGreaterThan(120);
  });
});

test("on patrol a ship turns back before the guns; bound for its station, it goes on", async () => {
  const game = await channelGame(400, 171, 199);
  guard(game, 172, 198);
  const ship = warship(game, 150);
  ship.setTargetTile(game.ref(230, MIDDLE));
  run(game, 120);
  expect(ship.health()).toBe(1000);
  expect(game.x(ship.tile())).toBeLessThan(171);
  send(game, ship, 230);
  run(game, 120);
  expect(game.x(ship.tile())).toBeGreaterThan(199);
  expect(ship.health()).toBeLessThan(1000);
});

test("a port closed by the ice is no gun: the ship keeps its station", async () => {
  const game = await setupSeasons([info("me", PlayerType.Human)], SUMMER);
  const me = game.player("me_id");
  const coast = tileNear(
    game,
    25,
    60.2,
    (t) => game.isLand(t) && game.neighbors(t).some((n) => game.isOcean(n)),
  );
  me.conquer(coast);
  me.buildUnit(UnitType.Port, coast, {});
  const water = (lon: number, lat: number, deep: number) =>
    tileNear(
      game,
      lon,
      lat,
      (t) => game.isWater(t) && game.magnitude(t) >= deep,
    );
  const station = water(18.5, 55.5, 2);
  const at = water(24.5, 59.8, 1);
  const ship = me.buildUnit(UnitType.Warship, at, { patrolTile: at });
  game.addExecution(new WarshipExecution(ship));
  run(game, 2);
  game.addExecution(new MoveWarshipExecution(me, [ship.id()], station));
  run(game, 400);
  ship.modifyHealth(-600);
  for (let i = 0; i < 900 && ship.warshipState().state !== "docked"; i++) {
    run(game, 1);
  }
  expect(ship.warshipState().state).toBe("docked");
  turnTo(game, DEEP_WINTER);
  expect(run(game, 300)).not.toContain(KEPT_BACK);
  expect(ship.warshipState().patrolTile).toBe(station);
});
